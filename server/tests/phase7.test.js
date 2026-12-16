import test from 'node:test';
import assert from 'node:assert/strict';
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
    failNextCreate: false,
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
      if (this.failNextCreate) {
        this.failNextCreate = false;
        throw new Error('Simulated DB write failure');
      }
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
      if (update.$set) {
        Object.assign(next, update.$set);
      }
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] || 0) + Number(delta);
        }
      }
      if (!update.$set && !update.$inc) {
        Object.assign(next, update);
      }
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

async function setupHarness({ useSession = false } = {}) {
  const UserModel = createInMemoryModel([], 'user_id');
  const FacilityModel = createInMemoryModel([], 'facility_id');
  const AvailabilityModel = createInMemoryModel([], 'availability_id');
  const TruckModel = createInMemoryModel([], 'truck_id');
  const BookingModel = createInMemoryModel([], 'booking_id');
  const PaymentModel = createInMemoryModel([], 'booking_id');
  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'phase7-test-secret-with-more-than-32-characters-888';

  const runTx = async (work) => work(useSession ? { id: 'mock-session' } : null);

  const authDeps = {
    UserModel,
    tokenStore,
    getOtpSecret: () => '',
    jwtOptions: { secret: jwtSecret, expiresIn: '1h' }
  };

  const app = createApp({
    getDbStatus: () => 'connected',
    authDeps,
    facilityDeps: { FacilityModel, AvailabilityModel, BookingModel, runTx },
    availabilityDeps: { FacilityModel, AvailabilityModel, BookingModel, runTx },
    truckDeps: { TruckModel, BookingModel, runTx },
    bookingDeps: {
      BookingModel,
      AvailabilityModel,
      FacilityModel,
      TruckModel,
      PaymentModel,
      runTx
    }
  });

  const farmer1 = await request(app).post('/api/auth/register').send({
    user_id: 'FARM01', name: 'Ramesh Kulkarni', phone: '9845123001',
    district: 'Hubli', role: 'Farmer', password: 'Password123!'
  });
  const farmer2 = await request(app).post('/api/auth/register').send({
    user_id: 'FARM02', name: 'Basavaraj Patil', phone: '9845123002',
    district: 'Dharwad', role: 'Farmer', password: 'Password123!'
  });
  const owner1 = await request(app).post('/api/auth/register').send({
    user_id: 'OWN01', name: 'Anand Shetty', phone: '9900112201',
    district: 'Hubli', role: 'Owner', password: 'Password123!'
  });
  const owner2 = await request(app).post('/api/auth/register').send({
    user_id: 'OWN02', name: 'Prakash Angadi', phone: '9900112202',
    district: 'Belgaum', role: 'Owner', password: 'Password123!'
  });
  const trn1 = await request(app).post('/api/auth/register').send({
    user_id: 'TRN01', name: 'VRL Reefer Logistics', phone: '9740011001',
    district: 'Hubli', role: 'Transporter', password: 'Password123!'
  });

  const tokens = {
    farmer1: farmer1.body.token,
    farmer2: farmer2.body.token,
    owner1: owner1.body.token,
    owner2: owner2.body.token,
    trn1: trn1.body.token
  };

  const facRes = await request(app)
    .post('/api/facilities')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      name: 'Sahyadri Agro Cold Hub',
      location: 'Hubli',
      latitude: '15.3647',
      longitude: '75.1240',
      capacity_tonnes: 500,
      temperature_range: '0°C to 4°C',
      price_per_tonne: 140,
      supported_crops: ['Onion', 'Potato']
    });
  const facility = facRes.body.facility;

  const slotRes = await request(app)
    .post('/api/availability')
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      facility_id: facility.facility_id,
      from_date: '2026-12-01',
      to_date: '2026-12-31',
      free_capacity_tonnes: 100
    });
  const slot = slotRes.body.slot;

  const trkRes = await request(app)
    .post('/api/trucks')
    .set('Authorization', `Bearer ${tokens.trn1}`)
    .send({
      truck_id: 'KA-25-TR-4410',
      capacity_tonnes: 25,
      route_from: 'Hubli',
      route_to: 'Bengaluru',
      contact_number: '9740011001'
    });
  const truck = trkRes.body.truck;

  return {
    app,
    tokens,
    facility,
    slot,
    truck,
    models: { UserModel, FacilityModel, AvailabilityModel, TruckModel, BookingModel, PaymentModel }
  };
}

test('Rejects missing and invalid authentication on booking endpoints', async () => {
  const { app } = await setupHarness();

  assert.equal((await request(app).post('/api/bookings').send({})).status, 401);
  assert.equal((await request(app).get('/api/bookings/my')).status, 401);
  assert.equal((await request(app).get('/api/bookings/owner')).status, 401);
  assert.equal((await request(app).get('/api/owner/dashboard')).status, 401);
  assert.equal(
    (await request(app).get('/api/bookings/my').set('Authorization', 'Bearer bad.jwt.token')).status,
    401
  );
});

test('Booking creation validates references, dates, crops, capacity, trucks, and stores historical snapshots', async () => {
  const { app, tokens, facility, slot, truck, models } = await setupHarness();

  // Invalid ObjectId references
  assert.equal(
    (await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability: 'bad-oid', crop: 'Onion', quantity_tonnes: 10, start_date: '2026-12-05', end_date: '2026-12-10'
    })).status,
    400
  );
  assert.equal(
    (await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id, truck: 'bad-oid', crop: 'Onion', quantity_tonnes: 10, start_date: '2026-12-05', end_date: '2026-12-10'
    })).status,
    400
  );

  // Unsupported crop
  const badCrop = await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
    availability_id: slot.availability_id, crop: 'Mango', quantity_tonnes: 10, start_date: '2026-12-05', end_date: '2026-12-10'
  });
  assert.equal(badCrop.status, 400);
  assert.match(badCrop.body.error, /not supported/);

  // Dates outside availability window or reversed
  assert.equal(
    (await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id, crop: 'Onion', quantity_tonnes: 10, start_date: '2026-11-28', end_date: '2026-12-10'
    })).status,
    400
  );
  assert.equal(
    (await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id, crop: 'Onion', quantity_tonnes: 10, start_date: '2026-12-15', end_date: '2026-12-10'
    })).status,
    400
  );

  // Invalid quantity & quantity exceeding capacity
  assert.equal(
    (await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id, crop: 'Onion', quantity_tonnes: 0, start_date: '2026-12-05', end_date: '2026-12-10'
    })).status,
    400
  );
  assert.equal(
    (await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id, crop: 'Onion', quantity_tonnes: 150, start_date: '2026-12-05', end_date: '2026-12-10'
    })).status,
    409
  );

  // Valid booking ignores client-supplied user_id, status, price_per_tonne
  const created = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({
      availability_id: slot.availability_id,
      truck_id: truck.truck_id,
      user_id: 'FARM02',
      status: 'Confirmed',
      price_per_tonne: 1,
      crop: 'onion',
      quantity_tonnes: 20,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    });

  assert.equal(created.status, 201);
  const b = created.body.booking;
  assert.equal(b.user_id, 'FARM01');
  assert.equal(b.status, 'Requested');
  assert.equal(b.crop, 'Onion');
  assert.equal(b.facility_name, facility.name);
  assert.equal(b.facility_location, facility.location);
  assert.equal(b.price_per_tonne, 140);
  assert.equal(b.truck_snapshot.truck_id, 'KA-25-TR-4410');
  assert.equal(b.capacity_deducted, true);
  assert.equal(b.truck_reserved, true);

  // Slot capacity deducted and truck reserved atomically
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 80);
  assert.equal(models.TruckModel.rows[0].is_available, false);
  assert.equal(models.TruckModel.rows[0].reserved_booking_id, b.booking_id);
});

test('Farmer and Owner role and ownership restrictions are strictly enforced', async () => {
  const { app, tokens, slot } = await setupHarness();

  // Owner and Transporter cannot create Farmer bookings
  for (const t of [tokens.owner1, tokens.trn1]) {
    assert.equal(
      (await request(app).post('/api/bookings').set('Authorization', `Bearer ${t}`).send({
        availability_id: slot.availability_id, crop: 'Onion', quantity_tonnes: 10, start_date: '2026-12-05', end_date: '2026-12-10'
      })).status,
      403
    );
  }

  const created = await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
    availability_id: slot.availability_id, crop: 'Onion', quantity_tonnes: 10, start_date: '2026-12-05', end_date: '2026-12-10'
  });
  const bkgId = created.body.booking.booking_id;

  // Farmer 2 cannot view Farmer 1's booking
  assert.equal(
    (await request(app).get(`/api/bookings/${bkgId}`).set('Authorization', `Bearer ${tokens.farmer2}`)).status,
    403
  );
  // Owner 2 cannot view or manage Owner 1's booking
  assert.equal(
    (await request(app).get(`/api/bookings/${bkgId}`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/confirm`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/decline`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
  // Farmer cannot confirm/decline/complete or access owner dashboard
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/confirm`).set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/bookings/owner').set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/owner/dashboard').set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    403
  );

  // Owning Farmer & Owning Owner can read
  assert.equal(
    (await request(app).get(`/api/bookings/${bkgId}`).set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    200
  );
  assert.equal(
    (await request(app).get(`/api/bookings/${bkgId}`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    200
  );
  assert.equal(
    (await request(app).get('/api/bookings/my').set('Authorization', `Bearer ${tokens.farmer1}`)).body.bookings.length,
    1
  );
  assert.equal(
    (await request(app).get('/api/bookings/owner').set('Authorization', `Bearer ${tokens.owner1}`)).body.bookings.length,
    1
  );
  assert.equal(
    (await request(app).get('/api/owner/dashboard').set('Authorization', `Bearer ${tokens.owner1}`)).body.bookings.length,
    1
  );
});

test('Confirm, complete, duplicate confirmation prevention, historical price billing, and duplicate bill prevention', async () => {
  const { app, tokens, facility, slot, truck, models } = await setupHarness();

  const bkgRes = await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
    availability_id: slot.availability_id,
    truck_id: truck.truck_id,
    crop: 'Onion',
    quantity_tonnes: 10,
    start_date: '2026-12-05',
    end_date: '2026-12-10' // 5 days * 10 MT * 140 = 7000
  });
  const bkgId = bkgRes.body.booking.booking_id;

  // Cannot complete before confirming -> 409
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/complete`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );

  // Concurrent confirm race: only 1 succeeds, capacity remains 90 (not 80)
  const [c1, c2] = await Promise.all([
    request(app).post(`/api/bookings/${bkgId}/confirm`).set('Authorization', `Bearer ${tokens.owner1}`),
    request(app).post(`/api/bookings/${bkgId}/confirm`).set('Authorization', `Bearer ${tokens.owner1}`)
  ]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 90);

  // Cannot decline after Confirmed -> 409
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/decline`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );

  // Owner increases facility price from 140 -> 300 AFTER booking; billing must still use historical 140!
  await request(app)
    .put(`/api/facilities/${facility.facility_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      name: facility.name,
      location: facility.location,
      latitude: facility.latitude,
      longitude: facility.longitude,
      capacity_tonnes: facility.capacity_tonnes,
      temperature_range: facility.temperature_range,
      price_per_tonne: 300,
      supported_crops: facility.supported_crops
    });

  const compRes = await request(app)
    .post(`/api/bookings/${bkgId}/complete`)
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(compRes.status, 200);
  assert.equal(compRes.body.status, 'Completed');
  assert.equal(compRes.body.amount, 7000);
  assert.match(compRes.body.payment_id, /^PAY-/);

  // Truck reservation released on completion
  assert.equal(models.TruckModel.rows[0].is_available, true);
  assert.equal(models.TruckModel.rows[0].reserved_by_booking, null);

  // Payment record created as Pending
  assert.equal(models.PaymentModel.rows.length, 1);
  assert.equal(models.PaymentModel.rows[0].payment_status, 'Pending');
  assert.equal(models.PaymentModel.rows[0].amount, 7000);

  // Duplicate completion rejected -> 409 and no second bill created
  const dupComp = await request(app)
    .post(`/api/bookings/${bkgId}/complete`)
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(dupComp.status, 409);
  assert.equal(models.PaymentModel.rows.length, 1);
});

test('Declining a booking restores capacity and releases truck once, never twice', async () => {
  const { app, tokens, slot, truck, models } = await setupHarness();

  const bkgRes = await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
    availability_id: slot.availability_id,
    truck_id: truck.truck_id,
    crop: 'Potato',
    quantity_tonnes: 25,
    start_date: '2026-12-05',
    end_date: '2026-12-10'
  });
  const bkgId = bkgRes.body.booking.booking_id;
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 75);
  assert.equal(models.TruckModel.rows[0].is_available, false);

  // Concurrent decline attempts: only 1 succeeds, capacity restored to 100 (never 125)
  const [d1, d2] = await Promise.all([
    request(app).post(`/api/bookings/${bkgId}/decline`).set('Authorization', `Bearer ${tokens.owner1}`),
    request(app).post(`/api/bookings/${bkgId}/decline`).set('Authorization', `Bearer ${tokens.owner1}`)
  ]);
  assert.deepEqual([d1.status, d2.status].sort(), [200, 409]);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 100);
  assert.equal(models.TruckModel.rows[0].is_available, true);
  assert.equal(models.TruckModel.rows[0].reserved_by_booking, null);
  assert.equal(models.BookingModel.rows[0].capacity_deducted, false);

  // Cannot confirm after Declined -> 409
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/confirm`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );
});

test('Concurrent booking attempts prevent over-allocating capacity and double-booking trucks', async () => {
  const { app, tokens, slot, truck, models } = await setupHarness();

  // Two farmers concurrently try to book 60 MT each from a 100 MT slot
  const [b1, b2] = await Promise.all([
    request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id,
      crop: 'Onion',
      quantity_tonnes: 60,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    }),
    request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer2}`).send({
      availability_id: slot.availability_id,
      crop: 'Onion',
      quantity_tonnes: 60,
      start_date: '2026-12-06',
      end_date: '2026-12-11'
    })
  ]);

  assert.deepEqual([b1.status, b2.status].sort(), [201, 409]);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 40);

  // Two farmers concurrently try to reserve the same 25 MT truck for 10 MT each
  const [t1, t2] = await Promise.all([
    request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
      availability_id: slot.availability_id,
      truck_id: truck.truck_id,
      crop: 'Onion',
      quantity_tonnes: 10,
      start_date: '2026-12-12',
      end_date: '2026-12-15'
    }),
    request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer2}`).send({
      availability_id: slot.availability_id,
      truck_id: truck.truck_id,
      crop: 'Onion',
      quantity_tonnes: 10,
      start_date: '2026-12-12',
      end_date: '2026-12-15'
    })
  ]);

  assert.deepEqual([t1.status, t2.status].sort(), [201, 409]);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 30);
});

test('Transaction rollback leaves zero partial changes when truck reservation or booking insert fails', async () => {
  const { app, tokens, slot, truck, models } = await setupHarness();

  // Case 1: Truck capacity (25 MT) < requested qty (30 MT) -> capacity must roll back to 100 MT
  const failTruckCap = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({
      availability_id: slot.availability_id,
      truck_id: truck.truck_id,
      crop: 'Onion',
      quantity_tonnes: 30,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    });
  assert.equal(failTruckCap.status, 400);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 100);
  assert.equal(models.TruckModel.rows[0].is_available, true);
  assert.equal(models.BookingModel.rows.length, 0);

  // Case 2: BookingModel.create crashes mid-flight -> both capacity and truck reservation roll back
  models.BookingModel.failNextCreate = true;
  const failInsert = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({
      availability_id: slot.availability_id,
      truck_id: truck.truck_id,
      crop: 'Onion',
      quantity_tonnes: 15,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    });
  assert.equal(failInsert.status, 500);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 100);
  assert.equal(models.TruckModel.rows[0].is_available, true);
  assert.equal(models.TruckModel.rows[0].reserved_by_booking, null);
  assert.equal(models.BookingModel.rows.length, 0);
});

test('Farmer booking cancellation enforces ownership/state, restores capacity, and prevents duplicate cancellation', async () => {
  const { app, tokens, slot, truck, models } = await setupHarness();

  const bkgRes = await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
    availability_id: slot.availability_id,
    truck_id: truck.truck_id,
    crop: 'Onion',
    quantity_tonnes: 20,
    start_date: '2026-12-05',
    end_date: '2026-12-10'
  });
  assert.equal(bkgRes.status, 201);
  const bkgId = bkgRes.body.booking.booking_id;
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 80);
  assert.equal(models.TruckModel.rows[0].is_available, false);

  // Another farmer or owner cannot cancel farmer1's booking -> 403
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/cancel`).set('Authorization', `Bearer ${tokens.farmer2}`)).status,
    403
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/cancel`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    403
  );

  // Concurrent cancel attempts: only 1 succeeds (200), duplicate fails (409), capacity restored once to 100
  const [c1, c2] = await Promise.all([
    request(app).post(`/api/bookings/${bkgId}/cancel`).set('Authorization', `Bearer ${tokens.farmer1}`),
    request(app).post(`/api/bookings/${bkgId}/cancel`).set('Authorization', `Bearer ${tokens.farmer1}`)
  ]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
  assert.equal(models.AvailabilityModel.rows[0].free_capacity_tonnes, 100);
  assert.equal(models.TruckModel.rows[0].is_available, true);
  assert.equal(models.TruckModel.rows[0].reserved_by_booking, null);
  assert.equal(models.BookingModel.rows[0].status, 'Cancelled');
  assert.equal(models.BookingModel.rows[0].capacity_deducted, false);

  // Owner cannot confirm or decline after Cancelled -> 409
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/confirm`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${bkgId}/decline`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );

  // Confirmed booking cannot be cancelled by Farmer -> 409
  const bkg2Res = await request(app).post('/api/bookings').set('Authorization', `Bearer ${tokens.farmer1}`).send({
    availability_id: slot.availability_id,
    crop: 'Potato',
    quantity_tonnes: 15,
    start_date: '2026-12-12',
    end_date: '2026-12-15'
  });
  const bkg2Id = bkg2Res.body.booking.booking_id;
  assert.equal(
    (await request(app).post(`/api/bookings/${bkg2Id}/confirm`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    200
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${bkg2Id}/cancel`).set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    409
  );
});
