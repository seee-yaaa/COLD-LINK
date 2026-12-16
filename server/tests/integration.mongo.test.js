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
  Payment
} from '../src/models/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SQLITE_PATH = path.resolve(__dirname, '../../coldlink.db');

const LIVE_TEST_URI = env.testMongoUri || '';
const SKIP_REASON = LIVE_TEST_URI
  ? false
  : 'TEST_MONGODB_URI is not configured; live MongoDB Atlas integration testing is pending.';

async function cleanTestCollections() {
  await Promise.all([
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

      const app = createApp();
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
        Payment.syncIndexes()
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
          capacity_tonnes: 30,
          route_from: 'Hubli',
          route_to: 'Bengaluru',
          contact_number: '9111111104'
        });
      assert.equal(trkRes.status, 201);

      // 3. Transaction rollback when truck is undersized (capacity 30 < qty 40): slot capacity remains 60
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

      const [p1, p2] = await Promise.all([
        request(app)
          .post(`/api/payments/${completed.body.payment_id}/pay`)
          .set('Authorization', `Bearer ${winnerToken}`)
          .send({ payment_method: 'UPI', amount: completed.body.amount }),
        request(app)
          .post(`/api/payments/${completed.body.payment_id}/pay`)
          .set('Authorization', `Bearer ${winnerToken}`)
          .send({ payment_method: 'Cash', amount: completed.body.amount })
      ]);
      assert.deepEqual([p1.status, p2.status].sort(), [200, 409]);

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
