import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTokenBlacklist } from '../src/utils/tokenBlacklist.js';
import { importSqliteToMongo, readSqliteSnapshot } from '../src/seed/importSqlite.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SQLITE_PATH = path.resolve(__dirname, '../../coldlink.db');

function newOid() {
  return new mongoose.Types.ObjectId().toHexString();
}

function matchesCondition(val, cond) {
  if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
    const keys = Object.keys(cond);
    if (keys.some((k) => k.startsWith('$'))) {
      for (const [op, target] of Object.entries(cond)) {
        if (op === '$in') {
          if (!target.map(String).includes(String(val))) return false;
        } else if (op === '$ne') {
          if (String(val) === String(target)) return false;
        } else if (op === '$lte') {
          if (!(val <= target)) return false;
        } else if (op === '$gte') {
          if (!(val >= target)) return false;
        }
      }
      return true;
    }
  }
  if (cond === null) return val === null || val === undefined;
  return String(val) === String(cond);
}

function matchesFilter(doc, filter) {
  if (!filter) return true;
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or') {
      if (!v.some((sub) => matchesFilter(doc, sub))) return false;
    } else if (!matchesCondition(doc[k], v)) {
      return false;
    }
  }
  return true;
}

function createInMemoryModel(initialRows = [], uniqueField = null) {
  const rows = initialRows.map((r) => ({ ...r }));

  return {
    rows,
    async find(filter = {}) {
      return rows.filter((r) => matchesFilter(r, filter)).map((r) => ({ ...r }));
    },
    findOne(filter = {}) {
      const found = rows.find((r) => matchesFilter(r, filter)) || null;
      const makeResult = (includePassword = false) => {
        if (!found) return null;
        const copy = { ...found };
        if (!includePassword) delete copy.password_hash;
        return copy;
      };
      const promise = Promise.resolve(makeResult(false));
      promise.select = (fields) => Promise.resolve(makeResult(String(fields).includes('+password_hash')));
      return promise;
    },
    async create(input) {
      const items = Array.isArray(input) ? input : [input];
      const created = items.map((item) => {
        if (uniqueField && rows.some((r) => r[uniqueField] === item[uniqueField])) {
          const err = new Error('Duplicate key');
          err.code = 11000;
          throw err;
        }
        const doc = {
          _id: item._id || newOid(),
          ...item,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        rows.push(doc);
        return { ...doc };
      });
      return Array.isArray(input) ? created : created[0];
    },
    async findOneAndUpdate(filter, update) {
      const idx = rows.findIndex((r) => matchesFilter(r, filter));
      if (idx === -1) return null;
      const next = { ...rows[idx] };
      if (update.$set) Object.assign(next, update.$set);
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] || 0) + Number(delta);
        }
      }
      if (!update.$set && !update.$inc) Object.assign(next, update);
      next.updatedAt = new Date().toISOString();
      rows[idx] = next;
      return { ...next };
    },
    async findOneAndDelete(filter) {
      const idx = rows.findIndex((r) => matchesFilter(r, filter));
      if (idx === -1) return null;
      const [removed] = rows.splice(idx, 1);
      return { ...removed };
    },
    async updateMany(filter, update) {
      const patch = update.$set ? update.$set : update;
      let modifiedCount = 0;
      for (let i = 0; i < rows.length; i += 1) {
        if (matchesFilter(rows[i], filter)) {
          rows[i] = { ...rows[i], ...patch, updatedAt: new Date().toISOString() };
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    },
    async deleteMany(filter) {
      let deletedCount = 0;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (matchesFilter(rows[i], filter)) {
          rows.splice(i, 1);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    }
  };
}

function createModels() {
  return {
    UserModel: createInMemoryModel([], 'user_id'),
    FacilityModel: createInMemoryModel([], 'facility_id'),
    AvailabilityModel: createInMemoryModel([], 'availability_id'),
    TruckModel: createInMemoryModel([], 'truck_id'),
    BookingModel: createInMemoryModel([], 'booking_id'),
    PaymentModel: createInMemoryModel([], 'booking_id')
  };
}

test('SQLite snapshot reads coldlink.db read-only without modifying the original database', () => {
  assert.equal(fs.existsSync(SQLITE_PATH), true, 'Expected coldlink.db to exist');
  const before = fs.statSync(SQLITE_PATH);
  const snapshot = readSqliteSnapshot(SQLITE_PATH);
  const after = fs.statSync(SQLITE_PATH);

  assert.equal(before.size, after.size);
  assert.equal(before.mtimeMs, after.mtimeMs);
  assert.equal(snapshot.users.length, 11);
  assert.equal(snapshot.facilities.length, 6);
  assert.equal(snapshot.availability.length, 6);
  assert.ok(snapshot.trucks.length >= 5);
  assert.equal(snapshot.bookings.length, 4);
  assert.equal(snapshot.payments.length, 2);
});

test('SQLite-to-MongoDB import preserves relationships, hashes passwords with bcrypt, avoids duplicates on rerun, and blocks prod by default', async () => {
  const models = createModels();
  const silentLogger = { info() {}, error() {} };

  // Production guard check
  await assert.rejects(
    () =>
      importSqliteToMongo({
        sqlitePath: SQLITE_PATH,
        models,
        nodeEnv: 'production',
        allowProd: false,
        logger: silentLogger
      }),
    /Refusing to run seed\/import in production/
  );

  // First import with ephemeral random secrets (empty resetPassword -> unique random bcrypt hashes)
  const firstRun = await importSqliteToMongo({
    sqlitePath: SQLITE_PATH,
    models,
    resetPassword: '',
    nodeEnv: 'development',
    logger: silentLogger
  });
  assert.equal(firstRun.users.inserted, 11);
  assert.equal(firstRun.facilities.inserted, 6);
  assert.equal(firstRun.availability.inserted, 6);
  assert.ok(firstRun.trucks.inserted >= 5);
  assert.equal(firstRun.bookings.inserted, 4);
  assert.equal(firstRun.payments.inserted, 2);

  // Passwords are bcryptjs hashes (never plaintext, never SQLite PBKDF2 salt$hex)
  for (const u of models.UserModel.rows) {
    assert.match(u.password_hash, /^\$2[aby]\$/);
  }

  // Active bookings BKG-401 & BKG-403 properly reserve their trucks; completed BKG-404 does not lock KA-22-TR-8821
  const trk4410 = models.TruckModel.rows.find((t) => t.truck_id === 'KA-25-TR-4410');
  const trk4418 = models.TruckModel.rows.find((t) => t.truck_id === 'KA-25-TR-4418');
  const trk8821 = models.TruckModel.rows.find((t) => t.truck_id === 'KA-22-TR-8821');
  assert.equal(trk4410.reserved_booking_id, 'BKG-401');
  assert.equal(trk4410.is_available, false);
  assert.equal(trk4418.reserved_booking_id, 'BKG-403');
  assert.equal(trk4418.is_available, false);
  assert.equal(trk8821.reserved_booking_id, null);
  assert.equal(trk8821.is_available, true);

  // Second rerun inserts 0 duplicates
  const secondRun = await importSqliteToMongo({
    sqlitePath: SQLITE_PATH,
    models,
    resetPassword: '',
    nodeEnv: 'development',
    logger: silentLogger
  });
  assert.equal(secondRun.users.inserted, 0);
  assert.equal(secondRun.facilities.inserted, 0);
  assert.equal(secondRun.availability.inserted, 0);
  assert.equal(secondRun.trucks.inserted, 0);
  assert.equal(secondRun.bookings.inserted, 0);
  assert.equal(secondRun.payments.inserted, 0);
  assert.equal(secondRun.users.skipped, 11);
});

test('Imported data supports end-to-end login, booking details for assigned Transporter, and payment after facility deletion', async () => {
  const models = createModels();
  await importSqliteToMongo({
    sqlitePath: SQLITE_PATH,
    models,
    resetPassword: 'TestImportPassword!2026',
    nodeEnv: 'test',
    logger: { info() {}, error() {} }
  });

  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'phase9-test-secret-with-more-than-32-characters-000';
  const runTx = async (work) => work(null);
  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel: models.UserModel,
      tokenStore,
      getOtpSecret: () => '',
      jwtOptions: { secret: jwtSecret, expiresIn: '1h' }
    },
    facilityDeps: { ...models, runTx },
    availabilityDeps: { ...models, runTx },
    truckDeps: { ...models, runTx },
    bookingDeps: { ...models, runTx },
    paymentDeps: { ...models, runTx }
  });

  const farmLogin = await request(app).post('/api/auth/login').send({
    identifier: 'FARM01',
    password: 'TestImportPassword!2026'
  });
  const ownLogin = await request(app).post('/api/auth/login').send({
    identifier: 'OWN01',
    password: 'TestImportPassword!2026'
  });
  const trn1Login = await request(app).post('/api/auth/login').send({
    identifier: 'TRN01',
    password: 'TestImportPassword!2026'
  });
  const trn2Login = await request(app).post('/api/auth/login').send({
    identifier: 'TRN02',
    password: 'TestImportPassword!2026'
  });
  assert.equal(farmLogin.status, 200);
  assert.equal(ownLogin.status, 200);
  assert.equal(trn1Login.status, 200);
  assert.equal(trn2Login.status, 200);

  // Assigned transporter TRN01 can view BKG-401; TRN02 cannot (403); BKG-402 (no truck) -> 403 for TRN01
  assert.equal(
    (await request(app).get('/api/bookings/BKG-401').set('Authorization', `Bearer ${trn1Login.body.token}`)).status,
    200
  );
  assert.equal(
    (await request(app).get('/api/bookings/BKG-401').set('Authorization', `Bearer ${trn2Login.body.token}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/bookings/BKG-402').set('Authorization', `Bearer ${trn1Login.body.token}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/bookings/BKG-MISSING').set('Authorization', `Bearer ${farmLogin.body.token}`)).status,
    404
  );

  // Logging out TRN02 does not revoke TRN01's token
  await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${trn2Login.body.token}`);
  assert.equal(
    (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${trn2Login.body.token}`)).status,
    401
  );
  assert.equal(
    (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${trn1Login.body.token}`)).status,
    200
  );

  // Delete FAC-202 (only has Completed BKG-402), then verify FARM01 can still view its historical booking & payment
  const delFac202 = await request(app)
    .delete('/api/facilities/FAC-202')
    .set('Authorization', `Bearer ${ownLogin.body.token}`);
  assert.equal(delFac202.status, 200);

  const farmBookings = await request(app)
    .get('/api/bookings/my')
    .set('Authorization', `Bearer ${farmLogin.body.token}`);
  assert.equal(farmBookings.status, 200);
  const bkg402 = farmBookings.body.bookings.find((b) => b.booking_id === 'BKG-402');
  assert.equal(bkg402.facility_name, 'Dharwad FreshVault Storage');
  assert.equal(bkg402.price_per_tonne, 125);

  const farmPayments = await request(app)
    .get('/api/payments/my')
    .set('Authorization', `Bearer ${farmLogin.body.token}`);
  assert.equal(farmPayments.status, 200);
  assert.equal(farmPayments.body.bills.some((p) => p.payment_id === 'PAY-501' && p.amount === 12500), true);
});

test('Booking creation rejects non-existent slot (404) and facility mismatch (400)', async () => {
  const models = createModels();
  await importSqliteToMongo({
    sqlitePath: SQLITE_PATH,
    models,
    resetPassword: 'TestImportPassword!2026',
    nodeEnv: 'test',
    logger: { info() {}, error() {} }
  });

  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel: models.UserModel,
      tokenStore: createTokenBlacklist(),
      getOtpSecret: () => '',
      jwtOptions: { secret: 'phase9-mismatch-secret-with-32-plus-chars', expiresIn: '1h' }
    },
    bookingDeps: { ...models, runTx: async (w) => w(null) }
  });

  const farmLogin = await request(app).post('/api/auth/login').send({
    identifier: 'FARM01',
    password: 'TestImportPassword!2026'
  });

  const missingSlot = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${farmLogin.body.token}`)
    .send({
      availability_id: 'AVL-999',
      crop: 'Onion',
      quantity_tonnes: 5,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    });
  assert.equal(missingSlot.status, 404);

  const facMismatch = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${farmLogin.body.token}`)
    .send({
      availability_id: 'AVL-301',
      facility_id: 'FAC-202',
      crop: 'Onion',
      quantity_tonnes: 5,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    });
  assert.equal(facMismatch.status, 400);
  assert.match(facMismatch.body.error, /does not belong/);
});
