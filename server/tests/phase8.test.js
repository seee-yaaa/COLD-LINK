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
    }
  };
}

async function setupHarness() {
  const UserModel = createInMemoryModel([], 'user_id');
  const FacilityModel = createInMemoryModel([], 'facility_id');
  const AvailabilityModel = createInMemoryModel([], 'availability_id');
  const TruckModel = createInMemoryModel([], 'truck_id');
  const BookingModel = createInMemoryModel([], 'booking_id');
  const PaymentModel = createInMemoryModel([], 'booking_id');
  const tokenStore = createTokenBlacklist();
  const jwtSecret = 'phase8-test-secret-with-more-than-32-characters-555';
  const runTx = async (work) => work(null);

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
    bookingDeps: { BookingModel, AvailabilityModel, FacilityModel, TruckModel, PaymentModel, runTx },
    paymentDeps: { PaymentModel, BookingModel, FacilityModel, runTx }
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
      free_capacity_tonnes: 200
    });
  const slot = slotRes.body.slot;

  // Create, confirm, and complete a booking -> generates PAY-... for 10 MT * 5 days * 140 = 7000
  const bkgRes = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({
      availability_id: slot.availability_id,
      crop: 'Onion',
      quantity_tonnes: 10,
      start_date: '2026-12-05',
      end_date: '2026-12-10'
    });
  const booking = bkgRes.body.booking;

  await request(app)
    .post(`/api/bookings/${booking.booking_id}/confirm`)
    .set('Authorization', `Bearer ${tokens.owner1}`);

  // Owner increases facility price after booking creation; historical price 140 must be preserved
  await request(app)
    .put(`/api/facilities/${facility.facility_id}`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({
      ...facility,
      price_per_tonne: 250
    });

  const compRes = await request(app)
    .post(`/api/bookings/${booking.booking_id}/complete`)
    .set('Authorization', `Bearer ${tokens.owner1}`);

  return {
    app,
    tokens,
    facility,
    slot,
    booking,
    paymentId: compRes.body.payment_id,
    models: { UserModel, FacilityModel, AvailabilityModel, TruckModel, BookingModel, PaymentModel }
  };
}

test('Rejects unauthorized, wrong-role, and missing/invalid token requests on payment endpoints', async () => {
  const { app, tokens, paymentId } = await setupHarness();

  assert.equal((await request(app).get('/api/payments/my')).status, 401);
  assert.equal((await request(app).get('/api/payments/owner')).status, 401);
  assert.equal((await request(app).get(`/api/payments/${paymentId}`)).status, 401);
  assert.equal(
    (await request(app).post(`/api/payments/${paymentId}/pay`).send({ payment_method: 'UPI', amount: 7000 })).status,
    401
  );

  // Farmer 2 cannot view or pay Farmer 1's bill
  assert.equal(
    (await request(app).get(`/api/payments/${paymentId}`).set('Authorization', `Bearer ${tokens.farmer2}`)).status,
    403
  );
  assert.equal(
    (await request(app).post(`/api/payments/${paymentId}/pay`).set('Authorization', `Bearer ${tokens.farmer2}`).send({
      payment_method: 'UPI', amount: 7000
    })).status,
    403
  );

  // Owner 2 cannot view Owner 1's bill; Owner 1 & Transporter cannot hit /pay or /my
  assert.equal(
    (await request(app).get(`/api/payments/${paymentId}`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/payments/owner').set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    403
  );
  assert.equal(
    (await request(app).get('/api/payments/my').set('Authorization', `Bearer ${tokens.owner1}`)).status,
    403
  );
  assert.equal(
    (await request(app).get(`/api/payments/${paymentId}`).set('Authorization', `Bearer ${tokens.trn1}`)).status,
    403
  );
  assert.equal(
    (await request(app).post(`/api/payments/${paymentId}/pay`).set('Authorization', `Bearer ${tokens.owner1}`).send({
      payment_method: 'UPI', amount: 7000
    })).status,
    403
  );
});

test('Farmer and Owner payment listings and detail endpoints preserve historical bill amounts and redact sensitive fields', async () => {
  const { app, tokens, paymentId } = await setupHarness();

  const farmList = await request(app)
    .get('/api/payments/my')
    .set('Authorization', `Bearer ${tokens.farmer1}`);
  assert.equal(farmList.status, 200);
  assert.equal(farmList.body.bills.length, 1);
  assert.equal(farmList.body.bills[0].payment_id, paymentId);
  assert.equal(farmList.body.bills[0].rate, 140);
  assert.equal(farmList.body.bills[0].days, 5);
  assert.equal(farmList.body.bills[0].qty, 10);
  assert.equal(farmList.body.bills[0].amount, 7000);
  assert.equal(farmList.body.bills[0].payment_status, 'Pending');

  const farm2List = await request(app)
    .get('/api/payments/my')
    .set('Authorization', `Bearer ${tokens.farmer2}`);
  assert.equal(farm2List.status, 200);
  assert.equal(farm2List.body.bills.length, 0);

  const own1List = await request(app)
    .get('/api/payments/owner')
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(own1List.status, 200);
  assert.equal(own1List.body.bills.length, 1);
  assert.equal(own1List.body.bills[0].farmer_name, 'Ramesh Kulkarni');
  assert.equal(own1List.body.bills[0].password_hash, undefined);
  assert.equal(own1List.body.bills[0].amount, 7000);

  const own2List = await request(app)
    .get('/api/payments/owner')
    .set('Authorization', `Bearer ${tokens.owner2}`);
  assert.equal(own2List.status, 200);
  assert.equal(own2List.body.bills.length, 0);

  const farmDetail = await request(app)
    .get(`/api/payments/${paymentId}`)
    .set('Authorization', `Bearer ${tokens.farmer1}`);
  assert.equal(farmDetail.status, 200);
  assert.equal(farmDetail.body.payment.amount, 7000);

  const ownDetail = await request(app)
    .get(`/api/payments/${paymentId}`)
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(ownDetail.status, 200);
  assert.equal(ownDetail.body.payment.farmer_name, 'Ramesh Kulkarni');

  const missingDetail = await request(app)
    .get('/api/payments/PAY-MISSING')
    .set('Authorization', `Bearer ${tokens.farmer1}`);
  assert.equal(missingDetail.status, 404);
});

test('Payment validates method, sensitive input, missing/incorrect amount, and rejects non-completed bookings', async () => {
  const { app, tokens, slot, paymentId, models } = await setupHarness();

  // Invalid / non-pilot payment method -> 400
  const badMethod = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'Card', amount: 7000 });
  assert.equal(badMethod.status, 400);

  // Sensitive PIN / Card PAN patterns -> 400
  const pinRef = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'UPI', amount: 7000, payment_reference: 'upi pin 1234' });
  assert.equal(pinRef.status, 400);

  const cardDigitsRef = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'UPI', amount: 7000, payment_reference: '4111222233334444' });
  assert.equal(cardDigitsRef.status, 400);

  // Missing amount -> 400
  const missingAmt = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'UPI' });
  assert.equal(missingAmt.status, 400);

  // Incorrect amount -> 400
  const wrongAmt = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'UPI', amount: 500 });
  assert.equal(wrongAmt.status, 400);
  assert.match(wrongAmt.body.error, /must exactly match/);

  // Payment against a non-completed booking -> 409
  const uncompletedBkg = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({
      availability_id: slot.availability_id,
      crop: 'Potato',
      quantity_tonnes: 5,
      start_date: '2026-12-05',
      end_date: '2026-12-07'
    });
  const orphanPay = await models.PaymentModel.create({
    payment_id: 'PAY-UNCOMP',
    booking: uncompletedBkg.body.booking._id,
    booking_id: uncompletedBkg.body.booking.booking_id,
    farmer: uncompletedBkg.body.booking.farmer,
    user_id: 'FARM01',
    facility: uncompletedBkg.body.booking.facility,
    facility_name: uncompletedBkg.body.booking.facility_name,
    bill_date: '2026-12-07',
    amount: 1400,
    payment_method: '',
    payment_status: 'Pending',
    payment_date: null
  });

  const payNonCompleted = await request(app)
    .post(`/api/payments/${orphanPay.payment_id}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'Cash', amount: 1400 });
  assert.equal(payNonCompleted.status, 409);
  assert.match(payNonCompleted.body.error, /Completed/);
});

test('Farmer reports Cash/UPI payment as Reported and cannot self-verify; only facility Owner marks Paid', async () => {
  const { app, tokens, paymentId } = await setupHarness();

  // Client spoof of payment_status: 'Paid' on /pay alias or /report must stay 'Reported'
  const reportRes = await request(app)
    .post(`/api/payments/${paymentId}/pay`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({
      payment_method: 'UPI',
      amount: 7000,
      payment_reference: 'UTR412345678901',
      user_id: 'FARM02',
      payment_status: 'Paid'
    });

  assert.equal(reportRes.status, 200);
  assert.equal(reportRes.body.payment.payment_status, 'Reported');
  assert.equal(reportRes.body.payment.payment_method, 'UPI');
  assert.equal(reportRes.body.payment.reported_amount, 7000);
  assert.equal(reportRes.body.payment.payment_reference, 'UTR412345678901');
  assert.equal(reportRes.body.payment.reported_by, 'FARM01');
  assert.equal(reportRes.body.payment.payment_date, null);
  assert.equal(reportRes.body.payment.user_id, 'FARM01');
  assert.equal(reportRes.body.payment.settlement_history.length, 1);

  // Duplicate farmer report while Reported -> 409
  const dupReport = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'Cash', amount: 7000 });
  assert.equal(dupReport.status, 409);
  assert.match(dupReport.body.error, /pending owner verification/i);

  // Farmer and other Owners cannot verify or reject
  assert.equal(
    (await request(app).post(`/api/payments/${paymentId}/verify`).set('Authorization', `Bearer ${tokens.farmer1}`)).status,
    403
  );
  assert.equal(
    (await request(app).post(`/api/payments/${paymentId}/verify`).set('Authorization', `Bearer ${tokens.owner2}`)).status,
    403
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/payments/${paymentId}/reject`)
        .set('Authorization', `Bearer ${tokens.owner2}`)
        .send({ reason: 'Not my facility' })
    ).status,
    403
  );

  // Facility owner filters pending reports via ?status=Reported
  const pendingFilter = await request(app)
    .get('/api/payments/owner?status=Reported')
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(pendingFilter.status, 200);
  assert.equal(pendingFilter.body.bills.length, 1);

  // Facility owner verifies -> Paid with audit trail
  const verifyRes = await request(app)
    .post(`/api/payments/${paymentId}/verify`)
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.payment.payment_status, 'Paid');
  assert.match(verifyRes.body.payment.payment_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(verifyRes.body.payment.verified_by, 'OWN01');
  assert.equal(verifyRes.body.payment.verification_result, 'Approved');
  assert.equal(verifyRes.body.payment.settlement_history.length, 2);

  // Duplicate verify -> 409; farmer report after Paid -> 409
  assert.equal(
    (await request(app).post(`/api/payments/${paymentId}/verify`).set('Authorization', `Bearer ${tokens.owner1}`)).status,
    409
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/payments/${paymentId}/report`)
        .set('Authorization', `Bearer ${tokens.farmer1}`)
        .send({ payment_method: 'Cash', amount: 7000 })
    ).status,
    409
  );
});

test('Owner rejection requires reason, preserves audit history, and allows farmer re-reporting', async () => {
  const { app, tokens, paymentId } = await setupHarness();

  await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'UPI', amount: 7000, payment_reference: 'UTR-WRONG-01' });

  // Missing/too short reason -> 400
  const shortReason = await request(app)
    .post(`/api/payments/${paymentId}/reject`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ reason: 'no' });
  assert.equal(shortReason.status, 400);

  const rejectRes = await request(app)
    .post(`/api/payments/${paymentId}/reject`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ reason: 'UPI UTR not found in bank statement' });
  assert.equal(rejectRes.status, 200);
  assert.equal(rejectRes.body.payment.payment_status, 'Rejected');
  assert.equal(rejectRes.body.payment.verification_result, 'Rejected');
  assert.equal(rejectRes.body.payment.rejection_reason, 'UPI UTR not found in bank statement');
  assert.equal(rejectRes.body.payment.verified_by, 'OWN01');
  assert.equal(rejectRes.body.payment.payment_date, null);

  // Rejecting again while Rejected -> 409
  const dupReject = await request(app)
    .post(`/api/payments/${paymentId}/reject`)
    .set('Authorization', `Bearer ${tokens.owner1}`)
    .send({ reason: 'Duplicate reject attempt' });
  assert.equal(dupReject.status, 409);

  // Farmer can re-report via Cash or updated UPI reference
  const reReport = await request(app)
    .post(`/api/payments/${paymentId}/report`)
    .set('Authorization', `Bearer ${tokens.farmer1}`)
    .send({ payment_method: 'Cash', amount: 7000, payment_reference: 'Paid cash at gate' });
  assert.equal(reReport.status, 200);
  assert.equal(reReport.body.payment.payment_status, 'Reported');
  assert.equal(reReport.body.payment.rejection_reason, '');
  assert.equal(reReport.body.payment.settlement_history.length, 3);

  const verifyFinal = await request(app)
    .post(`/api/payments/${paymentId}/verify`)
    .set('Authorization', `Bearer ${tokens.owner1}`);
  assert.equal(verifyFinal.status, 200);
  assert.equal(verifyFinal.body.payment.payment_status, 'Paid');
  assert.equal(verifyFinal.body.payment.settlement_history.length, 4);
});

test('Concurrent payment reporting and concurrent owner verification allow only one success each', async () => {
  const { app, tokens, paymentId } = await setupHarness();

  const [r1, r2] = await Promise.all([
    request(app)
      .post(`/api/payments/${paymentId}/report`)
      .set('Authorization', `Bearer ${tokens.farmer1}`)
      .send({ payment_method: 'UPI', amount: 7000 }),
    request(app)
      .post(`/api/payments/${paymentId}/report`)
      .set('Authorization', `Bearer ${tokens.farmer1}`)
      .send({ payment_method: 'Cash', amount: 7000 })
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);

  const [v1, v2] = await Promise.all([
    request(app)
      .post(`/api/payments/${paymentId}/verify`)
      .set('Authorization', `Bearer ${tokens.owner1}`),
    request(app)
      .post(`/api/payments/${paymentId}/verify`)
      .set('Authorization', `Bearer ${tokens.owner1}`)
  ]);
  assert.deepEqual([v1.status, v2.status].sort(), [200, 409]);

  const check = await request(app)
    .get(`/api/payments/${paymentId}`)
    .set('Authorization', `Bearer ${tokens.farmer1}`);
  assert.equal(check.status, 200);
  assert.equal(check.body.payment.payment_status, 'Paid');
});
