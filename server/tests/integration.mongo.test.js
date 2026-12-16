import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB, getDbStatus } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { importSqliteToMongo } from '../src/seed/importSqlite.js';
import {
  User,
  Facility,
  Availability,
  Truck,
  Booking,
  Payment,
  RevokedToken,
  PasswordResetToken
} from '../src/models/index.js';
import { createTokenBlacklist } from '../src/utils/tokenBlacklist.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SQLITE_PATH = path.resolve(__dirname, '../../coldlink.db');

const LIVE_TEST_URI = env.testMongoUri || '';
const SKIP_REASON = LIVE_TEST_URI
  ? false
  : 'TEST_MONGODB_URI is not configured; live MongoDB Atlas integration testing is pending.';

async function cleanTestCollections() {
  await Promise.all([
    PasswordResetToken.deleteMany({}),
    RevokedToken.deleteMany({}),
    Payment.deleteMany({}),
    Booking.deleteMany({}),
    Truck.deleteMany({}),
    Availability.deleteMany({}),
    Facility.deleteMany({}),
    User.deleteMany({})
  ]);
}

test(
  'Live MongoDB Atlas integration: connection, indexes, concurrency, transactions, booking lifecycle, and SQLite import',
  { skip: SKIP_REASON },
  async () => {
    // Ensure separate test database is used and never points to dev/production DB
    if (env.mongoUri && LIVE_TEST_URI === env.mongoUri) {
      throw new Error('TEST_MONGODB_URI must be separate from MONGODB_URI.');
    }

    await connectDB(LIVE_TEST_URI, { maxRetries: 2, retryDelayMs: 500 });
    try {
      const dbName = mongoose.connection.name;
      assert.ok(dbName && dbName !== 'coldlink' && dbName !== 'coldlink_prod', `Unsafe DB target: ${dbName}`);
      assert.equal(getDbStatus(), 'connected');

      const sentResetEmails = [];
      const app = createApp({
        authDeps: {
          emailService: {
            async sendPasswordResetEmail(payload) {
              sentResetEmails.push(payload);
              return { delivered: true, provider: 'integration-capture' };
            }
          }
        }
      });
      const health = await request(app).get('/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.body.dbStatus, 'connected');
      assert.equal(health.body.dbConnected, true);

      await Promise.all([
        User.syncIndexes(),
        Facility.syncIndexes(),
        Availability.syncIndexes(),
        Truck.syncIndexes(),
        Booking.syncIndexes(),
        Payment.syncIndexes(),
        RevokedToken.syncIndexes()
      ]);

      await cleanTestCollections();

      // 1. Register users & verify unique index constraints (409)
      const farmer1 = await request(app).post('/api/auth/register').send({
        user_id: 'ITFARM1', name: 'Integration Farmer 1', phone: '9111111101',
        district: 'Hubli', role: 'Farmer', password: 'IntegrationPass!1'
      });
      const farmer2 = await request(app).post('/api/auth/register').send({
        user_id: 'ITFARM2', name: 'Integration Farmer 2', phone: '9111111102',
        district: 'Dharwad', role: 'Farmer', password: 'IntegrationPass!1'
      });
      const owner1 = await request(app).post('/api/auth/register').send({
        user_id: 'ITOWN1', name: 'Integration Owner 1', phone: '9111111103',
        district: 'Hubli', role: 'Owner', password: 'IntegrationPass!1'
      });
      const trn1 = await request(app).post('/api/auth/register').send({
        user_id: 'ITTRN1', name: 'Integration Transporter 1', phone: '9111111104',
        district: 'Hubli', role: 'Transporter', password: 'IntegrationPass!1'
      });
      assert.equal(farmer1.status, 201);
      assert.equal(farmer2.status, 201);
      assert.equal(owner1.status, 201);
      assert.equal(trn1.status, 201);

      const dupPhone = await request(app).post('/api/auth/register').send({
        user_id: 'ITFARM3', name: 'Dup Phone', phone: '9111111101',
        district: 'Hubli', role: 'Farmer', password: 'IntegrationPass!1'
      });
      assert.equal(dupPhone.status, 409);

      // 2. Facility, Availability, and Truck creation
      const facRes = await request(app)
        .post('/api/facilities')
        .set('Authorization', `Bearer ${owner1.body.token}`)
        .send({
          name: 'IT Cold Hub', location: 'Hubli', latitude: '15.3647', longitude: '75.1240',
          capacity_tonnes: 100, temperature_range: '0°C to 4°C', price_per_tonne: 140,
          supported_crops: ['Onion', 'Potato']
        });
      assert.equal(facRes.status, 201);
      const facility = facRes.body.facility;

      const slotRes = await request(app)
        .post('/api/availability')
        .set('Authorization', `Bearer ${owner1.body.token}`)
        .send({
          facility_id: facility.facility_id,
          from_date: '2026-12-01',
          to_date: '2026-12-31',
          free_capacity_tonnes: 60
        });
      assert.equal(slotRes.status, 201);
      const slot = slotRes.body.slot;

      const trkRes = await request(app)
        .post('/api/trucks')
        .set('Authorization', `Bearer ${trn1.body.token}`)
        .send({
          truck_id: 'KA-99-IT-1001',
          capacity_tonnes: 35,
          route_from: 'Hubli',
          route_to: 'Bengaluru',
          contact_number: '9111111104'
        });
      assert.equal(trkRes.status, 201);

      // 3. Transaction rollback when truck is undersized (capacity 35 < qty 40): slot capacity remains 60
      const failedRollback = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${farmer1.body.token}`)
        .send({
          availability_id: slot.availability_id,
          truck_id: 'KA-99-IT-1001',
          crop: 'Onion',
          quantity_tonnes: 40,
          start_date: '2026-12-05',
          end_date: '2026-12-10'
        });
      assert.equal(failedRollback.status, 400);
      const slotAfterRollback = await Availability.findOne({ availability_id: slot.availability_id });
      assert.equal(slotAfterRollback.free_capacity_tonnes, 60);

      // 4. Concurrent facility capacity & truck reservation race
      const [b1, b2] = await Promise.all([
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${farmer1.body.token}`)
          .send({
            availability_id: slot.availability_id,
            truck_id: 'KA-99-IT-1001',
            crop: 'Onion',
            quantity_tonnes: 35,
            start_date: '2026-12-05',
            end_date: '2026-12-10'
          }),
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${farmer2.body.token}`)
          .send({
            availability_id: slot.availability_id,
            truck_id: 'KA-99-IT-1001',
            crop: 'Onion',
            quantity_tonnes: 35,
            start_date: '2026-12-05',
            end_date: '2026-12-10'
          })
      ]);
      assert.deepEqual([b1.status, b2.status].sort(), [201, 409]);
      const winner = b1.status === 201 ? b1.body.booking : b2.body.booking;
      const slotAfterWin = await Availability.findOne({ availability_id: slot.availability_id });
      assert.equal(slotAfterWin.free_capacity_tonnes, 25);

      // 5. Decline & capacity restoration check on a second booking
      const bDeclineRes = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${farmer2.body.token}`)
        .send({
          availability_id: slot.availability_id,
          crop: 'Potato',
          quantity_tonnes: 15,
          start_date: '2026-12-12',
          end_date: '2026-12-15'
        });
      assert.equal(bDeclineRes.status, 201);
      const [dec1, dec2] = await Promise.all([
        request(app).post(`/api/bookings/${bDeclineRes.body.booking.booking_id}/decline`).set('Authorization', `Bearer ${owner1.body.token}`),
        request(app).post(`/api/bookings/${bDeclineRes.body.booking.booking_id}/decline`).set('Authorization', `Bearer ${owner1.body.token}`)
      ]);
      assert.deepEqual([dec1.status, dec2.status].sort(), [200, 409]);
      assert.equal((await Availability.findOne({ availability_id: slot.availability_id })).free_capacity_tonnes, 25);

      // 6. Confirm, complete (releases truck & generates Pending bill), and concurrent payment protection
      const winnerToken = winner.user_id === 'ITFARM1' ? farmer1.body.token : farmer2.body.token;
      assert.equal(
        (await request(app).post(`/api/bookings/${winner.booking_id}/confirm`).set('Authorization', `Bearer ${owner1.body.token}`)).status,
        200
      );
      const completed = await request(app)
        .post(`/api/bookings/${winner.booking_id}/complete`)
        .set('Authorization', `Bearer ${owner1.body.token}`);
      assert.equal(completed.status, 200);
      assert.equal(completed.body.amount, 24500); // 35 * 5 * 140

      // Partial unique index allows another booking to reserve KA-99-IT-1001 after winner Completed
      const releasedTruck = await Truck.findOne({ truck_id: 'KA-99-IT-1001' });
      assert.equal(releasedTruck.is_available, true);
      assert.equal(releasedTruck.reserved_by_booking, null);

      // Concurrent Cash/UPI reporting (Farmer) -> Reported, followed by Owner concurrent verification -> Paid
      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/payments/${completed.body.payment_id}/report`)
          .set('Authorization', `Bearer ${winnerToken}`)
          .send({ payment_method: 'UPI', amount: completed.body.amount, payment_reference: 'UTR998877665544' }),
        request(app)
          .post(`/api/payments/${completed.body.payment_id}/report`)
          .set('Authorization', `Bearer ${winnerToken}`)
          .send({ payment_method: 'Cash', amount: completed.body.amount })
      ]);
      assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);

      // Reject first -> re-report -> concurrent verify -> Paid
      const rejRes = await request(app)
        .post(`/api/payments/${completed.body.payment_id}/reject`)
        .set('Authorization', `Bearer ${owner1.body.token}`)
        .send({ reason: 'Please double-check UTR digit' });
      assert.equal(rejRes.status, 200);
      assert.equal(rejRes.body.payment.payment_status, 'Rejected');

      const reRep = await request(app)
        .post(`/api/payments/${completed.body.payment_id}/report`)
        .set('Authorization', `Bearer ${winnerToken}`)
        .send({ payment_method: 'Cash', amount: completed.body.amount, payment_reference: 'Paid cash receipt #12' });
      assert.equal(reRep.status, 200);
      assert.equal(reRep.body.payment.payment_status, 'Reported');

      const [v1, v2] = await Promise.all([
        request(app)
          .post(`/api/payments/${completed.body.payment_id}/verify`)
          .set('Authorization', `Bearer ${owner1.body.token}`),
        request(app)
          .post(`/api/payments/${completed.body.payment_id}/verify`)
          .set('Authorization', `Bearer ${owner1.body.token}`)
      ]);
      assert.deepEqual([v1.status, v2.status].sort(), [200, 409]);
      const paidDoc = await Payment.findOne({ payment_id: completed.body.payment_id });
      assert.equal(paidDoc.payment_status, 'Paid');
      assert.equal(paidDoc.verified_by, 'ITOWN1');
      assert.equal(paidDoc.verification_result, 'Approved');

      // 6b. Live Farmer booking cancellation & concurrent duplicate cancel guard
      const bCancelRes = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${farmer2.body.token}`)
        .send({
          availability_id: slot.availability_id,
          truck_id: 'KA-99-IT-1001',
          crop: 'Potato',
          quantity_tonnes: 10,
          start_date: '2026-12-16',
          end_date: '2026-12-18'
        });
      assert.equal(bCancelRes.status, 201);
      assert.equal((await Availability.findOne({ availability_id: slot.availability_id })).free_capacity_tonnes, 15);
      const [can1, can2] = await Promise.all([
        request(app).post(`/api/bookings/${bCancelRes.body.booking.booking_id}/cancel`).set('Authorization', `Bearer ${farmer2.body.token}`),
        request(app).post(`/api/bookings/${bCancelRes.body.booking.booking_id}/cancel`).set('Authorization', `Bearer ${farmer2.body.token}`)
      ]);
      assert.deepEqual([can1.status, can2.status].sort(), [200, 409]);
      assert.equal((await Availability.findOne({ availability_id: slot.availability_id })).free_capacity_tonnes, 25);
      assert.equal((await Truck.findOne({ truck_id: 'KA-99-IT-1001' })).is_available, true);

      // 6c. Persistent JWT revocation across simulated server restart
      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${farmer1.body.token}`);
      assert.equal(logoutRes.status, 200);
      const freshAppAfterRestart = createApp({
        authDeps: { tokenStore: createTokenBlacklist({ RevokedTokenModel: RevokedToken }) }
      });
      const meAfterRestart = await request(freshAppAfterRestart)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${farmer1.body.token}`);
      assert.equal(meAfterRestart.status, 401);
      assert.equal(meAfterRestart.body.error, 'Session has been logged out.');

      // 6d. Live MongoDB sparse email index + hashed single-use password reset flow
      await PasswordResetToken.ensureIndexes();
      const emailUserReg = await request(app).post('/api/auth/register').send({
        user_id: 'ITMAIL1',
        name: 'Integration Email User',
        phone: '9900000099',
        email: 'itmail1@example.com',
        role: 'Farmer',
        district: 'Hubli',
        password: 'InitialPassword!2026'
      });
      assert.equal(emailUserReg.status, 201);

      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'itmail1@example.com' });
      assert.equal(forgotRes.status, 200);
      assert.equal(sentResetEmails.length, 1);

      const liveRawToken = new URL(sentResetEmails[0].resetUrl).searchParams.get('token');
      const tokenRow = await PasswordResetToken.findOne({ user_id: 'ITMAIL1' });
      assert.ok(tokenRow);
      assert.notEqual(tokenRow.token_hash, liveRawToken);

      const [resetOne, resetTwo] = await Promise.all([
        request(app)
          .post('/api/auth/reset-password')
          .send({ token: liveRawToken, new_password: 'UpdatedLivePassword!2026' }),
        request(app)
          .post('/api/auth/reset-password')
          .send({ token: liveRawToken, new_password: 'UpdatedLivePassword2!2026' })
      ]);
      assert.deepEqual([resetOne.status, resetTwo.status].sort(), [200, 400]);

      const winnerPwd = resetOne.status === 200 ? 'UpdatedLivePassword!2026' : 'UpdatedLivePassword2!2026';
      const loserPwd = resetOne.status === 200 ? 'UpdatedLivePassword2!2026' : 'UpdatedLivePassword!2026';
      assert.equal(
        (await request(app).post('/api/auth/login').send({ identifier: 'itmail1@example.com', password: loserPwd })).status,
        401
      );
      const loginNewPwd = await request(app)
        .post('/api/auth/login')
        .send({ identifier: 'itmail1@example.com', password: winnerPwd });
      assert.equal(loginNewPwd.status, 200);

      // 7. SQLite import + idempotency + coldlink.db unchanged check
      await cleanTestCollections();
      const sqliteBefore = fs.statSync(SQLITE_PATH);
      const run1 = await importSqliteToMongo({ sqlitePath: SQLITE_PATH, resetPassword: 'LiveImport!2026', nodeEnv: 'test' });
      const run2 = await importSqliteToMongo({ sqlitePath: SQLITE_PATH, resetPassword: 'LiveImport!2026', nodeEnv: 'test' });
      const sqliteAfter = fs.statSync(SQLITE_PATH);

      assert.equal(sqliteBefore.size, sqliteAfter.size);
      assert.equal(sqliteBefore.mtimeMs, sqliteAfter.mtimeMs);
      assert.equal(run1.users.inserted, 11);
      assert.equal(run2.users.inserted, 0);
      assert.equal(run2.users.skipped, 11);
    } finally {
      await cleanTestCollections();
      await disconnectDB();
      assert.equal(getDbStatus(), 'disconnected');
    }
  }
);
