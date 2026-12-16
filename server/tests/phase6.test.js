import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTokenBlacklist } from '../src/utils/tokenBlacklist.js';
import { reserveTruckForBooking, releaseTruckReservation } from '../src/services/truckReservation.js';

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
    }
  };
}

async function setupHarness() {
  const UserModel = createInMemoryModel([], 'user_id');
  const TruckModel = createInMemoryModel([], 'truck_id');
  const BookingModel = createInMemoryModel([], 'booking_id');
  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'phase6-test-secret-with-more-than-32-characters-777';
  let txCount = 0;

  const runTx = async (work) => {
    txCount += 1;
    return work({ id: `mock-tx-${txCount}` });
  };

  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps: {
      UserModel,
      tokenStore,
      getOtpSecret: () => '',
      jwtOptions: { secret: jwtSecret, expiresIn: '1h' }
    },
    truckDeps: { TruckModel, BookingModel, runTx }
  });

  const regTrn1 = await request(app).post('/api/auth/register').send({
    user_id: 'TRN01', name: 'VRL Reefer Logistics', phone: '9740011001',
    district: 'Hubli', role: 'Transporter', password: 'Password123!'
  });
  const regTrn2 = await request(app).post('/api/auth/register').send({
    user_id: 'TRN02', name: 'Kaveri Cold Haul', phone: '9740011002',
    district: 'Belgaum', role: 'Transporter', password: 'Password123!'
  });
  const regFarmer = await request(app).post('/api/auth/register').send({
    user_id: 'FARM01', name: 'Ramesh Kulkarni', phone: '9845123001',
    district: 'Hubli', role: 'Farmer', password: 'Password123!'
  });
  const regOwner = await request(app).post('/api/auth/register').send({
    user_id: 'OWN01', name: 'Anand Shetty', phone: '9900112201',
    district: 'Hubli', role: 'Owner', password: 'Password123!'
  });

  return {
    app,
    TruckModel,
    BookingModel,
    getTxCount: () => txCount,
    tokens: {
      trn1: regTrn1.body.token,
      trn2: regTrn2.body.token,
      farmer: regFarmer.body.token,
      owner: regOwner.body.token
    },
    users: {
      trn1: regTrn1.body.user,
      trn2: regTrn2.body.user,
      farmer: regFarmer.body.user
    }
  };
}

const VALID_TRUCK = {
  truck_id: 'ka-25-tr-4410',
  capacity_tonnes: 12,
  route_from: 'Hubli',
  route_to: 'Bengaluru',
  contact_number: '9740011001'
};

test('Rejects missing or invalid auth on truck mutations, details, and transporter fleet endpoints', async () => {
  const { app } = await setupHarness();

  assert.equal((await request(app).get('/api/trucks/KA-25-TR-4410')).status, 401);
  assert.equal((await request(app).get('/api/transporter/trucks')).status, 401);
  assert.equal((await request(app).post('/api/trucks').send(VALID_TRUCK)).status, 401);
  assert.equal((await request(app).put('/api/trucks/KA-25-TR-4410').send(VALID_TRUCK)).status, 401);
  assert.equal((await request(app).patch('/api/trucks/KA-25-TR-4410/availability')).status, 401);
  assert.equal((await request(app).delete('/api/trucks/KA-25-TR-4410')).status, 401);
  assert.equal(
    (await request(app).get('/api/trucks').set('Authorization', 'Bearer invalid.jwt.token')).status,
    401
  );
});

test('Truck creation derives transporter from req.user and validates capacity, routes, contact, and uniqueness', async () => {
  const { app, tokens, users } = await setupHarness();

  // Client attempts to spoof transporter_id -> server must derive from JWT
  const created = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({ ...VALID_TRUCK, transporter_id: 'TRN02', transporter: newOid() });

  assert.equal(created.status, 201);
  assert.equal(created.body.truck.truck_id, 'KA-25-TR-4410');
  assert.equal(created.body.truck.transporter_id, 'TRN01');
  assert.equal(String(created.body.truck.transporter), users.trn1._id);
  assert.equal(created.body.truck.is_available, true);
  assert.equal(created.body.truck.reserved_by_booking, null);

  // Duplicate truck_id -> 409
  const dup = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send(VALID_TRUCK);
  assert.equal(dup.status, 409);

  // Invalid capacity <= 0
  const badCap = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({ ...VALID_TRUCK, truck_id: 'KA-25-TR-4411', capacity_tonnes: 0 });
  assert.equal(badCap.status, 400);

  // Same route_from and route_to -> 400
  const sameRoute = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({ ...VALID_TRUCK, truck_id: 'KA-25-TR-4412', route_from: 'Hubli', route_to: 'hubli' });
  assert.equal(sameRoute.status, 400);

  // Invalid contact_number -> 400
  const badPhone = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({ ...VALID_TRUCK, truck_id: 'KA-25-TR-4413', contact_number: '12345' });
  assert.equal(badPhone.status, 400);

  // Invalid truck_id format -> 400
  const badId = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({ ...VALID_TRUCK, truck_id: 'x' });
  assert.equal(badId.status, 400);
});

test('Farmers and Owners can view trucks without exposing sensitive user info, and cannot mutate trucks', async () => {
  const { app, tokens } = await setupHarness();

  await request(app).post('/api/trucks').set('Authorization', `Bearer ${tokens.trn1}`).send(VALID_TRUCK);
  await request(app).post('/api/trucks').set('Authorization', `Bearer ${tokens.trn2}`).send({
    truck_id: 'KA-22-TR-8821',
    capacity_tonnes: 16,
    route_from: 'Belgaum',
    route_to: 'Bengaluru',
    contact_number: '9740011002'
  });

  // Farmer and Owner can list & view truck details
  const listRes = await request(app)
    .get('/api/trucks?from=Hubli&minCap=10&availableOnly=true')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.trucks.length, 1);
  assert.equal(listRes.body.trucks[0].transporter_name, 'VRL Reefer Logistics');
  assert.equal(listRes.body.trucks[0].password_hash, undefined);

  const detailRes = await request(app)
    .get('/api/trucks/KA-22-TR-8821')
    .set('Authorization', `Bearer ${tokens.owner}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.body.truck.transporter_name, 'Kaveri Cold Haul');

  const badMinCap = await request(app)
    .get('/api/trucks?minCap=-5')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(badMinCap.status, 400);

  const missing = await request(app)
    .get('/api/trucks/KA-99-NONE')
    .set('Authorization', `Bearer ${tokens.farmer}`);
  assert.equal(missing.status, 404);

  // Farmer & Owner cannot access transporter fleet route or mutate trucks
  for (const roleToken of [tokens.farmer, tokens.owner]) {
    assert.equal(
      (await request(app).get('/api/transporter/trucks').set('Authorization', `Bearer ${roleToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).post('/api/trucks').set('Authorization', `Bearer ${roleToken}`).send({
        ...VALID_TRUCK, truck_id: 'KA-01-TR-0001'
      })).status,
      403
    );
    assert.equal(
      (await request(app).put('/api/trucks/KA-25-TR-4410').set('Authorization', `Bearer ${roleToken}`).send(VALID_TRUCK)).status,
      403
    );
    assert.equal(
      (await request(app).patch('/api/trucks/KA-25-TR-4410/availability').set('Authorization', `Bearer ${roleToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).delete('/api/trucks/KA-25-TR-4410').set('Authorization', `Bearer ${roleToken}`)).status,
      403
    );
  }
});

test('Transporters can list/update/toggle/delete only their own unreserved trucks', async () => {
  const { app, tokens, TruckModel } = await setupHarness();

  await request(app).post('/api/trucks').set('Authorization', `Bearer ${tokens.trn1}`).send(VALID_TRUCK);
  await request(app).post('/api/trucks').set('Authorization', `Bearer ${tokens.trn2}`).send({
    truck_id: 'KA-22-TR-8821',
    capacity_tonnes: 16,
    route_from: 'Belgaum',
    route_to: 'Bengaluru',
    contact_number: '9740011002'
  });

  const myList = await request(app)
    .get('/api/transporter/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`);
  assert.equal(myList.status, 200);
  assert.equal(myList.body.trucks.length, 1);
  assert.equal(myList.body.trucks[0].truck_id, 'KA-25-TR-4410');

  // TRN02 cannot edit/toggle/delete TRN01's truck
  assert.equal(
    (await request(app).put('/api/trucks/KA-25-TR-4410').set('Authorization', `Bearer ${tokens.trn2}`).send(VALID_TRUCK)).status,
    403
  );
  assert.equal(
    (await request(app).patch('/api/trucks/KA-25-TR-4410/availability').set('Authorization', `Bearer ${tokens.trn2}`)).status,
    403
  );
  assert.equal(
    (await request(app).delete('/api/trucks/KA-25-TR-4410').set('Authorization', `Bearer ${tokens.trn2}`)).status,
    403
  );

  // TRN01 can update, toggle availability, and delete own unreserved truck
  const updated = await request(app)
    .put('/api/trucks/KA-25-TR-4410')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({
      capacity_tonnes: 14,
      route_from: 'Dharwad',
      route_to: 'Bengaluru',
      contact_number: '9740011099'
    });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.truck.capacity_tonnes, 14);
  assert.equal(updated.body.truck.route_from, 'Dharwad');

  const toggled = await request(app)
    .patch('/api/trucks/KA-25-TR-4410/availability')
    .set('Authorization', `Bearer ${tokens.trn1}`);
  assert.equal(toggled.status, 200);
  assert.equal(toggled.body.truck.is_available, false);

  const deleted = await request(app)
    .delete('/api/trucks/KA-25-TR-4410')
    .set('Authorization', `Bearer ${tokens.trn1}`);
  assert.equal(deleted.status, 200);
  assert.equal(TruckModel.rows.filter((t) => t.truck_id === 'KA-25-TR-4410').length, 0);
});

test('Active reservation blocks truck modification/deletion; deleting after completion preserves historical snapshots', async () => {
  const { app, tokens, users, TruckModel, BookingModel, getTxCount } = await setupHarness();

  const trkRes = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send(VALID_TRUCK);
  const truck = trkRes.body.truck;

  const bkg = await BookingModel.create({
    booking_id: 'BKG-TRK-1',
    farmer: users.farmer._id,
    user_id: 'FARM01',
    availability_id: 'AVL-301',
    truck: truck._id,
    truck_id: truck.truck_id,
    crop: 'Onion',
    quantity_tonnes: 10,
    start_date: '2026-12-05',
    end_date: '2026-12-10',
    status: 'Requested',
    truck_snapshot: {
      truck_id: truck.truck_id,
      route_from: truck.route_from,
      route_to: truck.route_to,
      capacity_tonnes: truck.capacity_tonnes
    }
  });

  await TruckModel.findOneAndUpdate(
    { _id: truck._id },
    { $set: { reserved_by_booking: bkg._id, reserved_booking_id: bkg.booking_id, is_available: false } }
  );

  // Reserved truck cannot be updated, toggled, or deleted
  assert.equal(
    (await request(app).put(`/api/trucks/${truck.truck_id}`).set('Authorization', `Bearer ${tokens.trn1}`).send(VALID_TRUCK)).status,
    409
  );
  assert.equal(
    (await request(app).patch(`/api/trucks/${truck.truck_id}/availability`).set('Authorization', `Bearer ${tokens.trn1}`)).status,
    409
  );
  assert.equal(
    (await request(app).delete(`/api/trucks/${truck.truck_id}`).set('Authorization', `Bearer ${tokens.trn1}`)).status,
    409
  );

  // Complete booking and release reservation -> deletion succeeds and preserves booking snapshot
  await BookingModel.findOneAndUpdate({ booking_id: bkg.booking_id }, { $set: { status: 'Completed' } });
  await releaseTruckReservation({
    truckObjectId: truck._id,
    bookingId: bkg.booking_id,
    TruckModel
  });

  // Also ensure Confirmed booking detected via Booking collection even if truck fields were out of sync
  await BookingModel.findOneAndUpdate({ booking_id: bkg.booking_id }, { $set: { status: 'Confirmed' } });
  assert.equal(
    (await request(app).delete(`/api/trucks/${truck.truck_id}`).set('Authorization', `Bearer ${tokens.trn1}`)).status,
    409
  );

  await BookingModel.findOneAndUpdate({ booking_id: bkg.booking_id }, { $set: { status: 'Completed' } });
  const delOk = await request(app)
    .delete(`/api/trucks/${truck.truck_id}`)
    .set('Authorization', `Bearer ${tokens.trn1}`);
  assert.equal(delOk.status, 200);
  assert.ok(getTxCount() > 0);

  const preserved = BookingModel.rows.find((b) => b.booking_id === bkg.booking_id);
  assert.equal(preserved.truck, null);
  assert.equal(preserved.truck_id, 'KA-25-TR-4410');
  assert.equal(preserved.truck_snapshot.route_to, 'Bengaluru');
});

test('Atomic truck reservation prevents double-booking and rejects undersized capacity', async () => {
  const { app, tokens, TruckModel, BookingModel } = await setupHarness();

  const trkRes = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({ ...VALID_TRUCK, capacity_tonnes: 12 });
  const truck = trkRes.body.truck;

  // Reject undersized truck
  await assert.rejects(
    () =>
      reserveTruckForBooking({
        truckLookup: { truck_id: truck.truck_id },
        bookingObjectId: newOid(),
        bookingId: 'BKG-BIG',
        requiredCapacity: 20,
        TruckModel,
        BookingModel
      }),
    (err) => err.status === 400 && /cannot carry 20 MT/.test(err.message)
  );

  // Concurrent reservation race: only 1 of 2 bookings succeeds; the other gets 409 Conflict
  const bkgOid1 = newOid();
  const bkgOid2 = newOid();
  const results = await Promise.allSettled([
    reserveTruckForBooking({
      truckLookup: { truck_id: truck.truck_id },
      bookingObjectId: bkgOid1,
      bookingId: 'BKG-RACE-1',
      requiredCapacity: 10,
      TruckModel,
      BookingModel
    }),
    reserveTruckForBooking({
      truckLookup: { truck_id: truck.truck_id },
      bookingObjectId: bkgOid2,
      bookingId: 'BKG-RACE-2',
      requiredCapacity: 10,
      TruckModel,
      BookingModel
    })
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.status, 409);

  // Release restores availability
  const released = await releaseTruckReservation({
    truckObjectId: truck._id,
    bookingId: fulfilled[0].value.reserved_booking_id,
    TruckModel
  });
  assert.equal(released.is_available, true);
  assert.equal(released.reserved_by_booking, null);
  assert.equal(released.reserved_booking_id, null);
});
