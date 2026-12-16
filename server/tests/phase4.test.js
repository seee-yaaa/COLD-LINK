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
    return Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && '$gt' in v) {
        return doc[k] !== null && doc[k] !== undefined && new Date(doc[k]).getTime() > new Date(v.$gt).getTime();
      }
      return String(doc[k]) === String(v);
    });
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
      if (
        rows.some(
          (u) =>
            u.user_id === data.user_id ||
            u.phone === data.phone ||
            (data.email && u.email && u.email === data.email)
        )
      ) {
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
    },
    async findOneAndUpdate(filter, update) {
      const idx = rows.findIndex((u) => matchesFilter(u, filter));
      if (idx === -1) return null;
      const next = { ...rows[idx], ...(update?.$set || {}), updatedAt: new Date().toISOString() };
      if (next.email && rows.some((u, i) => i !== idx && u.email === next.email)) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      rows[idx] = next;
      const copy = { ...next };
      delete copy.password_hash;
      return copy;
    }
  };
}

function createInMemoryResetTokenModel() {
  const rows = [];

  function matchesFilter(doc, filter) {
    if (!filter) return true;
    return Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && '$gt' in v) {
        return doc[k] !== null && doc[k] !== undefined && new Date(doc[k]).getTime() > new Date(v.$gt).getTime();
      }
      if (v === null) return doc[k] === null || doc[k] === undefined;
      return String(doc[k]) === String(v);
    });
  }

  return {
    rows,
    async create(data) {
      if (rows.some((r) => r.token_hash === data.token_hash)) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      const doc = { _id: crypto.randomBytes(12).toString('hex'), ...data };
      rows.push(doc);
      return { ...doc };
    },
    async updateMany(filter, update) {
      let modifiedCount = 0;
      for (let i = 0; i < rows.length; i += 1) {
        if (matchesFilter(rows[i], filter)) {
          rows[i] = { ...rows[i], ...(update?.$set || {}) };
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    },
    async findOneAndUpdate(filter, update) {
      const idx = rows.findIndex((r) => matchesFilter(r, filter));
      if (idx === -1) return null;
      rows[idx] = { ...rows[idx], ...(update?.$set || {}) };
      return { ...rows[idx] };
    }
  };
}

function buildTestHarness({
  otpSecret = '',
  loginMax = 50,
  forgotMax = 50,
  trustProxy = false,
  emailDelivered = true,
  emailProvider = emailDelivered ? 'resend' : 'disabled',
  nodeEnv = 'development',
  allowDemoReset = true,
  ttlMinutes = 30
} = {}) {
  const UserModel = createInMemoryUserModel();
  const ResetTokenModel = createInMemoryResetTokenModel();
  const sentEmails = [];
  const emailService = {
    async sendPasswordResetEmail(payload) {
      sentEmails.push(payload);
      return { delivered: emailDelivered, provider: emailProvider };
    }
  };
  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'test-jwt-secret-with-more-than-32-characters-1234';
  const authDeps = {
    UserModel,
    ResetTokenModel,
    tokenStore,
    emailService,
    getOtpSecret: () => otpSecret,
    getClientUrl: () => 'http://localhost:5173',
    getResetTtlMinutes: () => ttlMinutes,
    getNodeEnv: () => nodeEnv,
    getAllowDemoReset: () => allowDemoReset,
    getEmailProvider: () => emailProvider,
    jwtOptions: { secret: jwtSecret, expiresIn: '1h' },
    loginRateLimiter: createAuthRateLimiter({ windowMs: 60_000, max: loginMax }),
    forgotPasswordRateLimiter: createAuthRateLimiter({ windowMs: 60_000, max: forgotMax })
  };

  const { requireAuth, requireRole } = createAuthMiddleware({ UserModel, tokenStore, jwtSecret });
  const app = createApp({
    getDbStatus: () => 'connected',
    trustProxy,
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

  return { app, UserModel, ResetTokenModel, sentEmails, tokenStore, jwtSecret };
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

test('Persistent RevokedToken store preserves logout across server restarts and ignores/cleans expired entries', async () => {
  const persistedRows = [];
  const RevokedTokenModel = {
    async updateOne(filter, update, opts) {
      const existing = persistedRows.find((r) => r.jti === filter.jti);
      if (!existing && opts?.upsert) {
        persistedRows.push({ ...update.$setOnInsert });
      }
    },
    async findOne(filter) {
      const row = persistedRows.find((r) => r.jti === filter.jti);
      if (!row) return null;
      if (filter.expiresAt?.$gt && !(row.expiresAt > filter.expiresAt.$gt)) {
        return null;
      }
      return { ...row };
    },
    async countDocuments(filter) {
      return persistedRows.filter((r) => !filter?.expiresAt?.$gt || r.expiresAt > filter.expiresAt.$gt).length;
    },
    async deleteMany() {
      persistedRows.length = 0;
    }
  };

  const UserModel = createInMemoryUserModel();
  const jwtSecret = 'test-jwt-secret-with-more-than-32-characters-1234';

  // Instance 1 logs user in and logs them out
  const storeInstance1 = createTokenBlacklist({ RevokedTokenModel });
  const app1 = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel,
      tokenStore: storeInstance1,
      getOtpSecret: () => '',
      jwtOptions: { secret: jwtSecret, expiresIn: '1h' }
    }
  });

  const reg = await request(app1).post('/api/auth/register').send({
    user_id: 'FARM41',
    name: 'Farmer Forty One',
    phone: '9845123041',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password123!'
  });
  assert.equal(reg.status, 201);
  const token = reg.body.token;

  const logoutRes = await request(app1).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
  assert.equal(logoutRes.status, 200);
  assert.equal(persistedRows.length, 1);

  // Simulated server restart / second instance sharing the same RevokedTokenModel
  const storeInstance2 = createTokenBlacklist({ RevokedTokenModel });
  const app2 = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel,
      tokenStore: storeInstance2,
      getOtpSecret: () => '',
      jwtOptions: { secret: jwtSecret, expiresIn: '1h' }
    }
  });

  const afterRestart = await request(app2).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(afterRestart.status, 401);
  assert.equal(afterRestart.body.error, 'Session has been logged out.');
  assert.equal(await storeInstance2.size(), 1);

  // Expired revocation record is no longer counted or returned as active
  const pastExpSeconds = Math.floor((Date.now() - 60_000) / 1000);
  await storeInstance2.revoke('expired-jti', pastExpSeconds);
  assert.equal(await storeInstance2.isRevoked('expired-jti'), false);
  assert.equal(await storeInstance2.size(), 1);
});

test('Rate limiter honors X-Forwarded-For only when trustProxy is configured', async () => {
  // With trustProxy = false, spoofing X-Forwarded-For does not bypass the socket IP bucket
  const untrusted = buildTestHarness({ loginMax: 2, trustProxy: false });
  assert.equal((await request(untrusted.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.1').send({ identifier: 'NONE', password: 'x' })).status, 401);
  assert.equal((await request(untrusted.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.2').send({ identifier: 'NONE', password: 'x' })).status, 401);
  assert.equal((await request(untrusted.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.3').send({ identifier: 'NONE', password: 'x' })).status, 429);

  // With trustProxy = 1 (single trusted reverse proxy), distinct client IPs get independent buckets
  const proxied = buildTestHarness({ loginMax: 2, trustProxy: 1 });
  assert.equal((await request(proxied.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.10').send({ identifier: 'NONE', password: 'x' })).status, 401);
  assert.equal((await request(proxied.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.10').send({ identifier: 'NONE', password: 'x' })).status, 401);
  assert.equal((await request(proxied.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.10').send({ identifier: 'NONE', password: 'x' })).status, 429);

  // Different client IP behind the proxy is not blocked by client 10's failures
  assert.equal((await request(proxied.app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.11').send({ identifier: 'NONE', password: 'x' })).status, 401);
});

test('Optional email registration, PATCH /api/auth/email, and hashed single-use password reset flow', async () => {
  const { app, UserModel, ResetTokenModel, sentEmails } = buildTestHarness({ forgotMax: 5 });

  // Register user without email (legacy compatible) then link recovery email via PATCH /api/auth/email
  const regLegacy = await request(app).post('/api/auth/register').send({
    user_id: 'FARMER91',
    name: 'Legacy Compatible Farmer',
    phone: '9845123091',
    district: 'Hubli',
    role: 'Farmer',
    password: 'OldPassword!2026'
  });
  assert.equal(regLegacy.status, 201);
  assert.equal(regLegacy.body.user.email, undefined);

  // Wrong current password rejected
  const badPwdEmail = await request(app)
    .patch('/api/auth/email')
    .set('Authorization', `Bearer ${regLegacy.body.token}`)
    .send({ email: 'farmer91@example.com', current_password: 'WrongPassword!' });
  assert.equal(badPwdEmail.status, 401);

  const linkEmail = await request(app)
    .patch('/api/auth/email')
    .set('Authorization', `Bearer ${regLegacy.body.token}`)
    .send({ email: 'Farmer91@Example.com', current_password: 'OldPassword!2026' });
  assert.equal(linkEmail.status, 200);
  assert.equal(linkEmail.body.user.email, 'farmer91@example.com');

  // Register user with email directly; duplicate email rejected (409)
  const dupEmailReg = await request(app).post('/api/auth/register').send({
    user_id: 'FARMER92',
    name: 'Duplicate Email Farmer',
    phone: '9845123092',
    email: 'farmer91@example.com',
    district: 'Hubli',
    role: 'Farmer',
    password: 'Password!2026'
  });
  assert.equal(dupEmailReg.status, 409);

  // Non-enumerating forgot-password returns generic 200 for unknown and known emails
  const unknownForgot = await request(app)
    .post('/api/auth/forgot-password')
    .send({ email: 'nobody@example.com' });
  assert.equal(unknownForgot.status, 200);
  assert.equal(sentEmails.length, 0);

  const knownForgot = await request(app)
    .post('/api/auth/forgot-password')
    .send({ email: 'farmer91@example.com' });
  assert.equal(knownForgot.status, 200);
  assert.equal(knownForgot.body.message, unknownForgot.body.message);
  assert.equal(sentEmails.length, 1);

  const resetUrl = sentEmails[0].resetUrl;
  const rawToken = new URL(resetUrl).searchParams.get('token');
  assert.ok(rawToken && rawToken.length >= 64);

  // Token stored as SHA-256 hash, never plaintext
  assert.equal(ResetTokenModel.rows.length, 1);
  assert.notEqual(ResetTokenModel.rows[0].token_hash, rawToken);
  assert.equal(
    ResetTokenModel.rows[0].token_hash,
    crypto.createHash('sha256').update(rawToken).digest('hex')
  );

  // Concurrent reset requests allow only ONE consumption
  const [resA, resB] = await Promise.all([
    request(app).post('/api/auth/reset-password').send({ token: rawToken, new_password: 'NewStrongPassword!2026' }),
    request(app).post('/api/auth/reset-password').send({ token: rawToken, new_password: 'OtherPassword!2026' })
  ]);
  assert.deepEqual([resA.status, resB.status].sort(), [200, 400]);

  const winnerPwd = resA.status === 200 ? 'NewStrongPassword!2026' : 'OtherPassword!2026';
  const loserPwd = resA.status === 200 ? 'OtherPassword!2026' : 'NewStrongPassword!2026';

  // Old password and loser concurrent password fail; winning password logs in via email or user_id
  assert.equal(
    (await request(app).post('/api/auth/login').send({ identifier: 'farmer91@example.com', password: 'OldPassword!2026' })).status,
    401
  );
  assert.equal(
    (await request(app).post('/api/auth/login').send({ identifier: 'farmer91@example.com', password: loserPwd })).status,
    401
  );
  const newLogin = await request(app)
    .post('/api/auth/login')
    .send({ identifier: 'farmer91@example.com', password: winnerPwd });
  assert.equal(newLogin.status, 200);
  assert.equal(newLogin.body.user.user_id, 'FARMER91');

  // Weak password on reset -> 400
  const weakReset = await request(app)
    .post('/api/auth/reset-password')
    .send({ token: 'abc', new_password: '123' });
  assert.equal(weakReset.status, 400);

  // Rate limiting on /forgot-password enforces max
  await request(app).post('/api/auth/forgot-password').send({ email: 'a@example.com' });
  await request(app).post('/api/auth/forgot-password').send({ email: 'b@example.com' });
  await request(app).post('/api/auth/forgot-password').send({ email: 'c@example.com' });
  const rateLimited = await request(app).post('/api/auth/forgot-password').send({ email: 'd@example.com' });
  assert.equal(rateLimited.status, 429);
  assert.ok(UserModel.rows.length === 1);
});

test('EMAIL_PROVIDER=disabled supports dev demo reset link, rejects invalid/expired tokens, and hides tokens in production', async () => {
  // 1. Development + EMAIL_PROVIDER=disabled returns generic 200 (never 500) + safe dev_reset_url only for registered email
  const devHarness = buildTestHarness({
    emailDelivered: false,
    emailProvider: 'disabled',
    nodeEnv: 'development',
    allowDemoReset: true
  });

  await request(devHarness.app).post('/api/auth/register').send({
    user_id: 'DEVRESET1',
    name: 'Dev Reset Farmer',
    phone: '9845123099',
    email: 'devreset@example.com',
    district: 'Hubli',
    role: 'Farmer',
    password: 'OldPassword!2026'
  });

  const unknownDisabled = await request(devHarness.app)
    .post('/api/auth/forgot-password')
    .send({ email: 'missing@example.com' });
  assert.equal(unknownDisabled.status, 200);
  assert.equal(unknownDisabled.body.email_delivery, 'disabled');
  assert.equal(unknownDisabled.body.dev_reset_url, undefined);

  const knownDisabled = await request(devHarness.app)
    .post('/api/auth/forgot-password')
    .set('Origin', 'http://localhost:5175')
    .send({ email: 'devreset@example.com' });
  assert.equal(knownDisabled.status, 200);
  assert.equal(knownDisabled.body.email_delivery, 'disabled');
  assert.match(knownDisabled.body.demo_notice, /EMAIL_PROVIDER=disabled/);
  assert.ok(knownDisabled.body.dev_reset_url.startsWith('http://localhost:5175/reset-password?token='));

  const devToken = new URL(knownDisabled.body.dev_reset_url).searchParams.get('token');
  assert.notEqual(devHarness.ResetTokenModel.rows[0].token_hash, devToken);

  // Invalid token rejected (400)
  const invalidTokenRes = await request(devHarness.app)
    .post('/api/auth/reset-password')
    .send({ token: 'non-existent-token', new_password: 'NewPassword!2026' });
  assert.equal(invalidTokenRes.status, 400);

  // Expired token rejected (400)
  devHarness.ResetTokenModel.rows[0].expiresAt = new Date(Date.now() - 60_000);
  const expiredTokenRes = await request(devHarness.app)
    .post('/api/auth/reset-password')
    .send({ token: devToken, new_password: 'NewPassword!2026' });
  assert.equal(expiredTokenRes.status, 400);

  // Fresh token succeeds once and blocks reuse
  const freshForgot = await request(devHarness.app)
    .post('/api/auth/forgot-password')
    .send({ email: 'devreset@example.com' });
  const freshToken = new URL(freshForgot.body.dev_reset_url).searchParams.get('token');
  const resetOk = await request(devHarness.app)
    .post('/api/auth/reset-password')
    .send({ token: freshToken, new_password: 'FinalResetPass!2026' });
  assert.equal(resetOk.status, 200);

  const reuseRes = await request(devHarness.app)
    .post('/api/auth/reset-password')
    .send({ token: freshToken, new_password: 'AnotherPass!2026' });
  assert.equal(reuseRes.status, 400);

  // 2. Production NEVER exposes dev_reset_url or delivery details even if allowDemoReset flag is true
  const prodHarness = buildTestHarness({
    emailDelivered: false,
    emailProvider: 'disabled',
    nodeEnv: 'production',
    allowDemoReset: true
  });
  await request(prodHarness.app).post('/api/auth/register').send({
    user_id: 'PRODRESET1',
    name: 'Prod Reset Farmer',
    phone: '9845123088',
    email: 'prodreset@example.com',
    district: 'Hubli',
    role: 'Farmer',
    password: 'ProdPassword!2026'
  });
  const prodForgot = await request(prodHarness.app)
    .post('/api/auth/forgot-password')
    .send({ email: 'prodreset@example.com' });
  assert.equal(prodForgot.status, 200);
  assert.equal(prodForgot.body.dev_reset_url, undefined);
  assert.equal(prodForgot.body.email_delivery, undefined);
  assert.equal(prodForgot.body.demo_notice, undefined);
});
