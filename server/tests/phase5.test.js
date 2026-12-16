import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTokenBlacklist } from '../src/utils/tokenBlacklist.js';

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
      const makeResult = () => (found ? { ...found } : null);
      const promise = Promise.resolve(makeResult());
      promise.select = () => Promise.resolve(makeResult());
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
      const patch = update.$set ? update.$set : update;
      rows[idx] = { ...rows[idx], ...patch, updatedAt: new Date().toISOString() };
      return { ...rows[idx] };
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

async function setupHarness() {
  const UserModel = createInMemoryModel([], 'user_id');
  const FacilityModel = createInMemoryModel([], 'facility_id');
  const AvailabilityModel = createInMemoryModel([], 'availability_id');
  const BookingModel = createInMemoryModel([], 'booking_id');
  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'phase5-test-secret-with-more-than-32-characters-999';
  let txCount = 0;

  const runTx = async (work) => {
    txCount += 1;
    return work({ id: `mock-session-${txCount}` });
  };

  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel,
      tokenStore,
      getOtpSecret: () => '',
      jwtOptions: { secret: jwtSecret, expiresIn: '1h' }
    },
    facilityDeps: { FacilityModel, AvailabilityModel, BookingModel, runTx },
    availabilityDeps: { FacilityModel, AvailabilityModel, BookingModel, runTx }
  });

  const regOwner1 = await request(app).post('/api/auth/register').send({
    user_id: 'OWN01', name: 'Owner One', phone: '9900112201',
    district: 'Hubli', role: 'Owner', password: 'Password123!'
  });
  const regOwner2 = await request(app).post('/api/auth/register').send({
    user_id: 'OWN02', name: 'Owner Two', phone: '9900112202',
    district: 'Belgaum', role: 'Owner', password: 'Password123!'
  });
  const regFarmer = await request(app).post('/api/auth/register').send({
    user_id: 'FARM01', name: 'Farmer One', phone: '9845123001',
    district: 'Hubli', role: 'Farmer', password: 'Password123!'
  });
  const regTransporter = await request(app).post('/api/auth/register').send({
    user_id: 'TRN01', name: 'Transporter One', phone: '9740011001',
    district: 'Hubli', role: 'Transporter', password: 'Password123!'
  });

  return {
    app,
    UserModel,
    FacilityModel,
    AvailabilityModel,
    BookingModel,
    getTxCount: () => txCount,
    tokens: {
      owner1: regOwner1.body.token,
      owner2: regOwner2.body.token,
      farmer: regFarmer.body.token,
      transporter: regTransporter.body.token
    },
    users: {
      owner1: regOwner1.body.user,
      owner2: regOwner2.body.user,
      farmer: regFarmer.body.user
    }
  };
}

const VALID_FACILITY = {
  name: 'Sahyadri Agro Cold Hub',
  location: 'Hubli',
  latitude: '15.3647',
  longitude: '75.1240',
  capacity_tonnes: 1200,
  temperature_range: '0°C to 4°C',
  price_per_tonne: 140,
  supported_crops: ['Onion', 'Potato', 'Tomato']
};

test('Rejects missing or invalid authentication on facility/availability mutations and bad tokens', async () => {
  const { app } = await setupHarness();

  assert.equal((await request(app).post('/api/facilities').send(VALID_FACILITY)).status, 401);
  assert.equal((await request(app).put('/api/facilities/FAC-201').send(VALID_FACILITY)).status, 401);
  assert.equal((await request(app).delete('/api/facilities/FAC-201')).status, 401);
  assert.equal((await request(app).post('/api/availability').send({})).status, 401);
  assert.equal(
    (await request(app).get('/api/facilities').set('Authorization', 'Bearer bad.token.here')).status,
    401
  );
  assert.equal(
    (await request(app).get('/api/availability').set('Authorization', 'Bearer bad.token.here')).status,
    401
  );
});

test('Facility creation derives owner from JWT (ignoring client owner_id) and validates fields', async () => {
  const { app, tokens, users } = await setupHarness();

  // Attempt to spoof owner_id in payload -> server must ignore and set OWN01
  const created = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, owner_id: 'OWN02', owner: newOid() });

  assert.equal(created.status, 201);
  assert.equal(created.body.facility.owner_id, 'OWN01');
  assert.equal(String(created.body.facility.owner), users.owner1._id);
  assert.match(created.body.facility.facility_id, /^FAC-/);

  // Invalid coordinates
  const badLat = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, latitude: '95.0' });
  assert.equal(badLat.status, 400);

  const badLng = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, longitude: '-200' });
  assert.equal(badLng.status, 400);

  // Invalid capacity, price, and empty crops
  const badCap = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, capacity_tonnes: -10 });
  assert.equal(badCap.status, 400);

  const badPrice = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, price_per_tonne: 0 });
  assert.equal(badPrice.status, 400);

  const badCrops = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, supported_crops: [] });
  assert.equal(badCrops.status, 400);
});

test('Farmer has read-only access; non-Owners are blocked from mutating facilities or availability', async () => {
  const { app, tokens } = await setupHarness();

  const facRes = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send(VALID_FACILITY);
  const fac = facRes.body.facility;

  const slotRes = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      free_capacity_tonnes: 200
    });
  const slot = slotRes.body.slot;

  // Farmer can list and view facilities & availability
  assert.equal(
    (await request(app).get('/api/facilities').set('Authorization', `Bearer ${tokens.farmer}`)).status,
    200
  );
  assert.equal(
    (await request(app).get(`/api/facilities/${fac.facility_id}`).set('Authorization', `Bearer ${tokens.farmer}`)).status,
    200
  );
  assert.equal(
    (await request(app).get(`/api/facilities/${fac._id}`).set('Authorization', `Bearer ${tokens.farmer}`)).status,
    200
  );
  assert.equal(
    (await request(app).get(`/api/facilities/${fac.facility_id}/availability`).set('Authorization', `Bearer ${tokens.farmer}`)).status,
    200
  );
  assert.equal(
    (await request(app).get('/api/availability').set('Authorization', `Bearer ${tokens.farmer}`)).status,
    200
  );
  assert.equal(
    (await request(app).get(`/api/availability/${slot.availability_id}`).set('Authorization', `Bearer ${tokens.farmer}`)).status,
    200
  );

  // Farmer & Transporter cannot create/update/delete facilities or availability
  for (const roleToken of [tokens.farmer, tokens.transporter]) {
    assert.equal(
      (await request(app).post('/api/facilities').set('Authorization', `Bearer ${roleToken}`).send(VALID_FACILITY)).status,
      403
    );
    assert.equal(
      (await request(app).put(`/api/facilities/${fac.facility_id}`).set('Authorization', `Bearer ${roleToken}`).send(VALID_FACILITY)).status,
      403
    );
    assert.equal(
      (await request(app).delete(`/api/facilities/${fac.facility_id}`).set('Authorization', `Bearer ${roleToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).post('/api/availability').set('Authorization', `Bearer ${roleToken}`).send({
        facility_id: fac.facility_id,
        from_date: '2027-01-01',
        to_date: '2027-01-31',
        free_capacity_tonnes: 100
      })).status,
      403
    );
    assert.equal(
      (await request(app).delete(`/api/availability/${slot.availability_id}`).set('Authorization', `Bearer ${roleToken}`)).status,
      403
    );
  }
});

test('Facility listing filters and 404 handling work accurately', async () => {
  const { app, tokens } = await setupHarness();

  await request(app).post('/api/facilities').set('Authorization', `Bearer ${tokens.owner1}`).send(VALID_FACILITY);
  await request(app).post('/api/facilities').set('Authorization', `Bearer ${tokens.owner2}`).send({
    ...VALID_FACILITY,
    name: 'Belgaum Grape Coolers',
    location: 'Belgaum',
    price_per_tonne: 180,
    supported_crops: ['Grapes']
  });

  const byLoc = await request(app)
    .get('/api/facilities?location=Belgaum')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(byLoc.status, 200);
  assert.equal(byLoc.body.facilities.length, 1);
  assert.equal(byLoc.body.facilities[0].name, 'Belgaum Grape Coolers');

  const byCropAndPrice = await request(app)
    .get('/api/facilities?crop=Onion&maxPrice=150')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(byCropAndPrice.status, 200);
  assert.equal(byCropAndPrice.body.facilities.length, 1);
  assert.equal(byCropAndPrice.body.facilities[0].owner_id, 'OWN01');

  const badMaxPrice = await request(app)
    .get('/api/facilities?maxPrice=-5')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(badMaxPrice.status, 400);

  const missingFac = await request(app)
    .get('/api/facilities/FAC-NONEXISTENT')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(missingFac.status, 404);
});

test('Owner ownership restrictions prevent modifying another Owner facility or availability', async () => {
  const { app, tokens } = await setupHarness();

  const facRes = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send(VALID_FACILITY);
  const fac = facRes.body.facility;

  const slotRes = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      free_capacity_tonnes: 100
    });
  const slot = slotRes.body.slot;

  assert.equal(
    (await request(app).put(`/api/facilities/${fac.facility_id}`).set('Authorization', `Bearer ${tokens.owner2}`).send(VALID_FACILITY)).status,
    403
  );
  assert.equal(
    (await request(app).delete(`/api/facilities/${fac.facility_id}`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
  assert.equal(
    (await request(app).post('/api/availability').set('Authorization', `Bearer ${tokens.owner2}`).send({
      facility_id: fac.facility_id,
      from_date: '2027-01-01',
      to_date: '2027-01-31',
      free_capacity_tonnes: 50
    })).status,
    403
  );
  assert.equal(
    (await request(app).patch(`/api/availability/${slot.availability_id}`).set('Authorization', `Bearer ${tokens.owner2}`).send({
      free_capacity_tonnes: 80
    })).status,
    403
  );
  assert.equal(
    (await request(app).delete(`/api/availability/${slot.availability_id}`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
});

test('Availability validates ObjectId refs, capacity <= facility capacity, calendar dates, and prevents overlapping ranges', async () => {
  const { app, tokens } = await setupHarness();

  const facRes = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, capacity_tonnes: 300 });
  const fac = facRes.body.facility;

  // Invalid ObjectId in body.facility
  const badOid = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility: 'not-an-objectid',
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      free_capacity_tonnes: 100
    });
  assert.equal(badOid.status, 400);

  // Capacity exceeding facility total capacity (350 > 300)
  const overCap = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility: fac._id,
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      free_capacity_tonnes: 350
    });
  assert.equal(overCap.status, 400);
  assert.match(overCap.body.error, /cannot exceed facility total capacity/);

  // Invalid calendar date (Feb 30) & reversed range
  const invalidCal = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-02-30',
      to_date: '2026-03-10',
      free_capacity_tonnes: 100
    });
  assert.equal(invalidCal.status, 400);

  const reversedDates = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-12-20',
      to_date: '2026-12-10',
      free_capacity_tonnes: 100
    });
  assert.equal(reversedDates.status, 400);

  // Create first valid slot: Dec 10 - Dec 20
  const slot1 = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility: fac._id,
      from_date: '2026-12-10',
      to_date: '2026-12-20',
      free_capacity_tonnes: 200
    });
  assert.equal(slot1.status, 201);

  // Overlapping slot (Dec 15 - Dec 25) -> 409
  const overlap = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-12-15',
      to_date: '2026-12-25',
      free_capacity_tonnes: 100
    });
  assert.equal(overlap.status, 409);
  assert.match(overlap.body.error, /overlap/);

  // Adjacent non-overlapping slot (Dec 21 - Dec 31) -> 201
  const slot2 = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-12-21',
      to_date: '2026-12-31',
      free_capacity_tonnes: 150
    });
  assert.equal(slot2.status, 201);

  // Updating slot2 to overlap slot1 -> 409
  const badUpdateOverlap = await request(app)
    .put(`/api/availability/${slot2.body.slot.availability_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      from_date: '2026-12-19',
      to_date: '2026-12-31',
      free_capacity_tonnes: 150
    });
  assert.equal(badUpdateOverlap.status, 409);

  // Updating slot2 to exceed facility capacity -> 400
  const badUpdateCap = await request(app)
    .patch(`/api/availability/${slot2.body.slot.availability_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ free_capacity_tonnes: 400 });
  assert.equal(badUpdateCap.status, 400);

  // Reducing facility total capacity below slot1's 200 MT -> 409
  const badFacilityShrink = await request(app)
    .put(`/api/facilities/${fac.facility_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ ...VALID_FACILITY, capacity_tonnes: 150 });
  assert.equal(badFacilityShrink.status, 409);
});

test('Safe deletion blocks active bookings and preserves historical booking snapshots inside transactions', async () => {
  const { app, tokens, users, BookingModel, AvailabilityModel, FacilityModel, getTxCount } = await setupHarness();

  const facRes = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send(VALID_FACILITY);
  const fac = facRes.body.facility;

  const slotRes = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: fac.facility_id,
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      free_capacity_tonnes: 200
    });
  const slot = slotRes.body.slot;

  // Insert an active Confirmed booking on this slot
  const activeBkg = await BookingModel.create({
    booking_id: 'BKG-ACTIVE',
    farmer: users.farmer._id,
    user_id: 'FARM01',
    availability: slot._id,
    availability_id: slot.availability_id,
    facility: fac._id,
    facility_id: fac.facility_id,
    crop: 'Onion',
    quantity_tonnes: 20,
    start_date: '2026-12-05',
    end_date: '2026-12-10',
    status: 'Confirmed',
    facility_name: fac.name,
    facility_location: fac.location,
    price_per_tonne: fac.price_per_tonne
  });

  // Shrinking slot dates outside active booking -> 409
  const shrinkErr = await request(app)
    .patch(`/api/availability/${slot.availability_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ from_date: '2026-12-06', to_date: '2026-12-31' });
  assert.equal(shrinkErr.status, 409);

  // Deleting slot or facility while active booking exists -> 409
  assert.equal(
    (await request(app).delete(`/api/availability/${slot.availability_id}`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );
  assert.equal(
    (await request(app).delete(`/api/facilities/${fac.facility_id}`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );

  // Mark booking Completed; now deleting facility succeeds and preserves historical snapshot
  await BookingModel.findOneAndUpdate({ booking_id: activeBkg.booking_id }, { $set: { status: 'Completed' } });

  const delFac = await request(app)
    .delete(`/api/facilities/${fac.facility_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(delFac.status, 200);
  assert.equal(FacilityModel.rows.length, 0);
  assert.equal(AvailabilityModel.rows.length, 0);

  // Historical booking record & snapshot preserved, ObjectId refs safely detached
  const preserved = BookingModel.rows.find((b) => b.booking_id === 'BKG-ACTIVE');
  assert.ok(preserved);
  assert.equal(preserved.facility, null);
  assert.equal(preserved.availability, null);
  assert.equal(preserved.facility_name, VALID_FACILITY.name);
  assert.equal(preserved.price_per_tonne, VALID_FACILITY.price_per_tonne);
  assert.ok(getTxCount() > 0, 'Expected transactional helper to be invoked');
});
