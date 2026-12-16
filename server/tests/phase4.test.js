import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { createTokenBlacklist } from '../src/utils/tokenBlacklist.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';
import { createAuthRateLimiter } from '../src/middleware/rateLimit.js';

function createInMemoryUserModel(seed = []) {
  const rows = [...seed];

  function matchesFilter(doc, filter) {
    if (!filter) return true;
    if (Array.isArray(filter.$or)) {
      return filter.$or.some((sub) => matchesFilter(doc, sub));
    }
    return Object.entries(filter).every(([k, v]) => doc[k] === v);
  }

  return {
    rows,
    findOne(filter) {
      const found = rows.find((u) => matchesFilter(u, filter)) || null;
      const makeResult = (includePassword) => {
        if (!found) return null;
        const copy = { ...found };
        if (!includePassword) delete copy.password_hash;
        return copy;
      };
      const promise = Promise.resolve(makeResult(false));
      promise.select = (fields) => Promise.resolve(makeResult(String(fields).includes('+password_hash')));
      return promise;
    },
    async create(data) {
      if (rows.some((u) => u.user_id === data.user_id || u.phone === data.phone)) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      const doc = {
        _id: crypto.randomBytes(12).toString('hex'),
        ...data,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      rows.push(doc);
      return { ...doc };
    }
  };
}

function buildTestHarness({ otpSecret = '', loginMax = 50 } = {}) {
  const UserModel = createInMemoryUserModel();
  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'test-jwt-secret-with-more-than-32-characters-1234';
  const authDeps = {
    UserModel,
    tokenStore,
    getOtpSecret: () => otpSecret,
    jwtOptions: { secret: jwtSecret, expiresIn: '1h' },
    loginRateLimiter: createAuthRateLimiter({ windowMs: 60_000, max: loginMax })
  };

  const { requireAuth, requireRole } = createAuthMiddleware({ UserModel, tokenStore, jwtSecret });
  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps,
    registerExtraRoutes(expressApp) {
      expressApp.get('/api/test-rbac/farmer', requireAuth, requireRole('Farmer'), (req, res) => {
        res.json({ ok: true, role: req.user.role });
      });
      expressApp.get('/api/test-rbac/owner', requireAuth, requireRole('Owner'), (req, res) => {
        res.json({ ok: true, role: req.user.role });
      });
      expressApp.get('/api/test-rbac/transporter', requireAuth, requireRole('Transporter'), (req, res) => {
        res.json({ ok: true, role: req.user.role });
      });
    }
  });

  return { app, UserModel, tokenStore, jwtSecret };
}

test('Password hashing uses bcryptjs and verifies correctly', async () => {
  const plain = 'StrongPass!2026';
  const hashed = await hashPassword(plain);
  assert.notEqual(hashed, plain);
  assert.match(hashed, /^\$2[aby]\$/);
  assert.equal(await verifyPassword(plain, hashed), true);
  assert.equal(await verifyPassword('WrongPass!2026', hashed), false);
});

test('Successful registration hashes password, strips password_hash, and returns JWT', async () => {
  const { app, UserModel } = buildTestHarness();
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      user_id: 'farm10',
      name: 'Kiran Patil',
      phone: '9845123010',
      district: 'Hubli',
      role: 'Farmer',
      password: 'Password123!'
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.user.user_id, 'FARM10');
  assert.equal(res.body.user.role, 'Farmer');
  assert.equal(res.body.user.password_hash, undefined);
  assert.ok(res.body.token);

  assert.equal(UserModel.rows.length, 1);
  assert.notEqual(UserModel.rows[0].password_hash, 'Password123!');
  assert.match(UserModel.rows[0].password_hash, /^\$2[aby]\$/);
});

test('Registration rejects duplicate phone, duplicate user_id, weak password, and invalid role', async () => {
  const { app } = buildTestHarness();

  await request(app).post('/api/auth/register').send({
    user_id: 'FARM10',
    name: 'Kiran Patil',
    phone: '9845123010',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });

  const dupPhone = await request(app).post('/api/auth/register').send({
    user_id: 'FARM11',
    name: 'Other Farmer',
    phone: '9845123010',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });
  assert.equal(dupPhone.status, 409);
  assert.match(dupPhone.body.error, /Phone number/);

  const dupId = await request(app).post('/api/auth/register').send({
    user_id: 'FARM10',
    name: 'Other Farmer',
    phone: '9845123011',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });
  assert.equal(dupId.status, 409);

  const weakPw = await request(app).post('/api/auth/register').send({
    user_id: 'FARM12',
    name: 'Weak Pw',
    phone: '9845123012',
    district: 'Hubli',
    role: 'Farmer',
    password: '123'
  });
  assert.equal(weakPw.status, 400);
  assert.match(weakPw.body.error, /at least 8 characters/);

  const badRole = await request(app).post('/api/auth/register').send({
    user_id: 'ADM01',
    name: 'Admin Attempt',
    phone: '9845123013',
    district: 'Hubli',
    role: 'Admin',
    password: 'Password123!'
  });
  assert.equal(badRole.status, 400);
});

test('Successful login by user_id or phone and rejection of incorrect password', async () => {
  const { app } = buildTestHarness();
  await request(app).post('/api/auth/register').send({
    user_id: 'OWN10',
    name: 'Anand Shetty',
    phone: '9900112299',
    district: 'Hubli',
    role: 'Owner',
    password: 'OwnerPass!1'
  });

  const byId = await request(app).post('/api/auth/login').send({
    identifier: 'own10',
    password: 'OwnerPass!1'
  });
  assert.equal(byId.status, 200);
  assert.equal(byId.body.user.user_id, 'OWN10');
  assert.equal(byId.body.user.password_hash, undefined);
  assert.ok(byId.body.token);

  const byPhone = await request(app).post('/api/auth/login').send({
    identifier: '9900112299',
    password: 'OwnerPass!1'
  });
  assert.equal(byPhone.status, 200);
  assert.equal(byPhone.body.user.user_id, 'OWN10');

  const wrongPw = await request(app).post('/api/auth/login').send({
    identifier: 'OWN10',
    password: 'WrongPassword'
  });
  assert.equal(wrongPw.status, 401);
  assert.equal(wrongPw.body.error, 'Invalid User ID / Phone or Password.');
});

test('Configured OTP secret enforces matching OTP without hardcoding', async () => {
  const { app } = buildTestHarness({ otpSecret: '9876' });
  const badOtp = await request(app).post('/api/auth/register').send({
    user_id: 'TRN10',
    name: 'Fleet Express',
    phone: '9740011099',
    district: 'Hubli',
    role: 'Transporter',
    password: 'FleetPass!1',
    otp: '0000'
  });
  assert.equal(badOtp.status, 400);
  assert.equal(badOtp.body.error, 'Invalid verification OTP.');

  const goodOtp = await request(app).post('/api/auth/register').send({
    user_id: 'TRN10',
    name: 'Fleet Express',
    phone: '9740011099',
    district: 'Hubli',
    role: 'Transporter',
    password: 'FleetPass!1',
    otp: '9876'
  });
  assert.equal(goodOtp.status, 201);
});

test('Protected routes reject missing, invalid, and expired tokens', async () => {
  const { app, UserModel, jwtSecret } = buildTestHarness();
  await request(app).post('/api/auth/register').send({
    user_id: 'FARM20',
    name: 'Farmer Twenty',
    phone: '9845123020',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });

  const missing = await request(app).get('/api/auth/me');
  assert.equal(missing.status, 401);
  assert.equal(missing.body.error, 'Authentication required.');

  const invalid = await request(app)
    .get('/api/auth/me')
    .set('Authorization', 'Bearer not.a.valid.jwt');
  assert.equal(invalid.status, 401);
  assert.equal(invalid.body.error, 'Invalid session token.');

  const expiredToken = signAccessToken(UserModel.rows[0], {
    secret: jwtSecret,
    expiresIn: -10
  });
  const expired = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${expiredToken}`);
  assert.equal(expired.status, 401);
  assert.equal(expired.body.error, 'Session token has expired.');
});

test('Role authorization enforces Farmer, Owner, and Transporter using authoritative DB role', async () => {
  const { app, UserModel, jwtSecret } = buildTestHarness();

  const farmRes = await request(app).post('/api/auth/register').send({
    user_id: 'FARM30',
    name: 'Farmer Thirty',
    phone: '9845123030',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });
  const ownRes = await request(app).post('/api/auth/register').send({
    user_id: 'OWN30',
    name: 'Owner Thirty',
    phone: '9900112230',
    district: 'Hubli',
    role: 'Owner',
    password: 'Password123!'
  });
  const trnRes = await request(app).post('/api/auth/register').send({
    user_id: 'TRN30',
    name: 'Transporter Thirty',
    phone: '9740011030',
    district: 'Hubli',
    role: 'Transporter',
    password: 'Password123!'
  });

  assert.equal(
    (await request(app).get('/api/test-rbac/farmer').set('Authorization', `Bearer ${farmRes.body.token}`)).status,
    200
  );
  assert.equal(
    (await request(app).get('/api/test-rbac/owner').set('Authorization', `Bearer ${farmRes.body.token}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/test-rbac/owner').set('Authorization', `Bearer ${ownRes.body.token}`)).status,
    200
  );
  assert.equal(
    (await request(app).get('/api/test-rbac/transporter').set('Authorization', `Bearer ${trnRes.body.token}`)).status,
    200
  );

  // Even if JWT claims role=Owner, server checks DB user role (Farmer) and rejects
  const forgedClaimToken = signAccessToken(
    { _id: UserModel.rows[0]._id, user_id: 'FARM30', role: 'Owner' },
    { secret: jwtSecret, expiresIn: '1h' }
  );
  const forgedAttempt = await request(app)
    .get('/api/test-rbac/owner')
    .set('Authorization', `Bearer ${forgedClaimToken}`);
  assert.equal(forgedAttempt.status, 403);
});

test('Logout invalidates JWT token so subsequent /api/auth/me calls are rejected', async () => {
  const { app } = buildTestHarness();
  const reg = await request(app).post('/api/auth/register').send({
    user_id: 'FARM40',
    name: 'Farmer Forty',
    phone: '9845123040',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });
  const token = reg.body.token;

  const beforeLogout = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(beforeLogout.status, 200);
  assert.equal(beforeLogout.body.user.user_id, 'FARM40');

  const logoutRes = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
  assert.equal(logoutRes.status, 200);
  assert.equal(logoutRes.body.ok, true);

  const afterLogout = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(afterLogout.status, 401);
  assert.equal(afterLogout.body.error, 'Session has been logged out.');
});

test('Login endpoint enforces rate limiting with HTTP 429', async () => {
  const { app } = buildTestHarness({ loginMax: 3 });

  for (let i = 0; i < 3; i += 1) {
    const res = await request(app).post('/api/auth/login').send({
      identifier: 'NONEXISTENT',
      password: 'Password123!'
    });
    assert.equal(res.status, 401);
  }

  const limited = await request(app).post('/api/auth/login').send({
    identifier: 'NONEXISTENT',
    password: 'Password123!'
  });
  assert.equal(limited.status, 429);
  assert.match(limited.body.error, /Too many/);
});
