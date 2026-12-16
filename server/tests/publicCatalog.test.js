import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTokenBlacklist } from '../src/utils/tokenBlacklist.js';
import { importSqliteToMongo } from '../src/seed/importSqlite.js';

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
    }
  };
}

async function setupPublicHarness() {
  const models = {
    UserModel: createInMemoryModel([], 'user_id'),
    FacilityModel: createInMemoryModel([], 'facility_id'),
    AvailabilityModel: createInMemoryModel([], 'availability_id'),
    TruckModel: createInMemoryModel([], 'truck_id'),
    BookingModel: createInMemoryModel([], 'booking_id'),
    PaymentModel: createInMemoryModel([], 'booking_id')
  };

  await importSqliteToMongo({
    sqlitePath: SQLITE_PATH,
    models,
    resetPassword: 'PublicTestPassword!2026',
    nodeEnv: 'test',
    logger: { info() {}, error() {} }
  });

  const runTx = async (work) => work(null);
  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel: models.UserModel,
      tokenStore: createTokenBlacklist(),
      getOtpSecret: () => '',
      jwtOptions: { secret: 'public-catalog-test-secret-32-chars-minimum', expiresIn: '1h' }
    },
    facilityDeps: { ...models, runTx },
    availabilityDeps: { ...models, runTx },
    truckDeps: { ...models, runTx },
    bookingDeps: { ...models, runTx },
    paymentDeps: { ...models, runTx },
    publicDeps: { ...models }
  });

  const farmerLogin = await request(app).post('/api/auth/login').send({
    identifier: 'FARM01',
    password: 'PublicTestPassword!2026'
  });
  const ownerLogin = await request(app).post('/api/auth/login').send({
    identifier: 'OWN01',
    password: 'PublicTestPassword!2026'
  });
  const trnLogin = await request(app).post('/api/auth/login').send({
    identifier: 'TRN01',
    password: 'PublicTestPassword!2026'
  });

  return {
    app,
    models,
    tokens: {
      farmer: farmerLogin.body.token,
      owner: ownerLogin.body.token,
      transporter: trnLogin.body.token
    }
  };
}

function assertNoPrivateFields(obj) {
  const serialized = JSON.stringify(obj);
  for (const forbidden of [
    '"password_hash"',
    '"phone"',
    '"contact_number"',
    '"owner"',
    '"owner_id"',
    '"transporter"',
    '"transporter_id"',
    '"reserved_by_booking"',
    '"reserved_booking_id"',
    '"_id"',
    '"__v"'
  ]) {
    assert.equal(serialized.includes(forbidden), false, `Found private field ${forbidden} in public response`);
  }
}

test('GET /api/public/overview returns safe landing summary and excludes all private fields', async () => {
  const { app } = await setupPublicHarness();

  const res = await request(app).get('/api/public/overview');
  assert.equal(res.status, 200);
  assert.equal(res.body.stats.facilities_count, 6);
  assert.equal(res.body.stats.available_facilities_count, 6);
  assert.equal(res.body.stats.total_free_capacity_tonnes, 2100);
  assert.ok(res.body.stats.active_trucks_count >= 3);
  assert.equal(res.body.facilities.length, 6);
  assert.equal(res.body.availability.length, 6);
  assert.ok(res.body.trucks.length >= 5);
  assert.ok(res.body.facilities[0].free_capacity_tonnes > 0);
  assert.ok(res.body.trucks[0].transporter_name);

  assertNoPrivateFields(res.body);
});

test('Public catalog GET endpoints allow unauthenticated browsing with filtering and zero private fields', async () => {
  const { app } = await setupPublicHarness();

  const facList = await request(app).get('/api/facilities?location=Hubli&crop=Onion&maxPrice=150');
  assert.equal(facList.status, 200);
  assert.equal(facList.body.facilities.length, 1);
  assert.equal(facList.body.facilities[0].facility_id, 'FAC-201');
  assertNoPrivateFields(facList.body);

  const facDetail = await request(app).get('/api/facilities/FAC-201');
  assert.equal(facDetail.status, 200);
  assert.equal(facDetail.body.facility.name, 'Sahyadri Agro Cold Hub');
  assertNoPrivateFields(facDetail.body);

  const facSlots = await request(app).get('/api/facilities/FAC-201/availability');
  assert.equal(facSlots.status, 200);
  assert.equal(facSlots.body.availability.length, 1);
  assertNoPrivateFields(facSlots.body);

  const availList = await request(app).get('/api/availability?facility_id=FAC-201&minCapacity=100');
  assert.equal(availList.status, 200);
  assert.equal(availList.body.availability.length, 1);
  assertNoPrivateFields(availList.body);

  const availDetail = await request(app).get('/api/availability/AVL-301');
  assert.equal(availDetail.status, 200);
  assert.equal(availDetail.body.slot.availability_id, 'AVL-301');
  assertNoPrivateFields(availDetail.body);

  const truckList = await request(app).get('/api/trucks?from=Belgaum&availableOnly=true');
  assert.equal(truckList.status, 200);
  assert.equal(truckList.body.trucks.length, 1);
  assert.equal(truckList.body.trucks[0].truck_id, 'KA-22-TR-8821');
  assert.equal(truckList.body.trucks[0].transporter_name, 'Kaveri Cold Haul');
  assertNoPrivateFields(truckList.body);
});

test('Unauthenticated visitors cannot probe internal owner_id, transporter_id, or facility ObjectId filters', async () => {
  const { app, models } = await setupPublicHarness();
  const facOid = models.FacilityModel.rows[0]._id;

  assert.equal((await request(app).get('/api/facilities?owner_id=OWN01')).status, 401);
  assert.equal((await request(app).get(`/api/availability?facility=${facOid}`)).status, 401);
  assert.equal((await request(app).get('/api/trucks?transporter_id=TRN01')).status, 401);
  assert.equal((await request(app).get('/api/trucks/KA-25-TR-4410')).status, 401);
});

test('Authenticated users still receive full authorized details while mutations remain role-protected', async () => {
  const { app, tokens } = await setupPublicHarness();

  // Authenticated Farmer can view full truck details including dispatch contact_number and owner-filtered lists
  const authedTrucks = await request(app)
    .get('/api/trucks?transporter_id=TRN01')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(authedTrucks.status, 200);
  assert.ok(authedTrucks.body.trucks[0].contact_number);

  const authedTruckDetail = await request(app)
    .get('/api/trucks/KA-22-TR-8821')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(authedTruckDetail.status, 200);
  assert.equal(authedTruckDetail.body.truck.contact_number, '9740011002');

  // Unauthenticated mutations -> 401
  assert.equal((await request(app).post('/api/facilities').send({})).status, 401);
  assert.equal((await request(app).put('/api/facilities/FAC-201').send({})).status, 401);
  assert.equal((await request(app).delete('/api/facilities/FAC-201')).status, 401);
  assert.equal((await request(app).post('/api/availability').send({})).status, 401);
  assert.equal((await request(app).patch('/api/availability/AVL-301').send({})).status, 401);
  assert.equal((await request(app).delete('/api/availability/AVL-301')).status, 401);
  assert.equal((await request(app).post('/api/trucks').send({})).status, 401);
  assert.equal((await request(app).put('/api/trucks/KA-22-TR-8821').send({})).status, 401);
  assert.equal((await request(app).patch('/api/trucks/KA-22-TR-8821/availability')).status, 401);
  assert.equal((await request(app).delete('/api/trucks/KA-22-TR-8821')).status, 401);

  // Wrong roles -> 403
  assert.equal(
    (await request(app).post('/api/facilities').set('Authorization', `Bearer ${tokens.farmer}`).send({})).status,
    403
  );
  assert.equal(
    (await request(app).post('/api/availability').set('Authorization', `Bearer ${tokens.transporter}`).send({})).status,
    403
  );
  assert.equal(
    (await request(app).post('/api/trucks').set('Authorization', `Bearer ${tokens.owner}`).send({})).status,
    403
  );
  assert.equal(
    (await request(app).post('/api/trucks').set('Authorization', `Bearer ${tokens.farmer}`).send({})).status,
    403
  );
});
