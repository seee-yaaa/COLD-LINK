import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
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

function oid() {
  return new mongoose.Types.ObjectId();
}

async function getValidationError(doc) {
  try {
    await doc.validate();
    return null;
  } catch (err) {
    return err;
  }
}

function hasIndex(schema, keys, opts = {}) {
  return schema.indexes().some(([spec, indexOpts]) => {
    const sameKeys = Object.keys(keys).length === Object.keys(spec).length &&
      Object.entries(keys).every(([k, v]) => spec[k] === v);
    if (!sameKeys) return false;
    if (opts.unique !== undefined && Boolean(indexOpts.unique) !== opts.unique) return false;
    if (opts.partial && !indexOpts.partialFilterExpression) return false;
    return true;
  });
}

test('All 6 models have timestamps enabled and expected collection names', () => {
  assert.equal(User.collection.collectionName, 'users');
  assert.equal(Facility.collection.collectionName, 'facilities');
  assert.equal(Availability.collection.collectionName, 'availability');
  assert.equal(Truck.collection.collectionName, 'trucks');
  assert.equal(Booking.collection.collectionName, 'bookings');
  assert.equal(Payment.collection.collectionName, 'payments');

  for (const Model of [User, Facility, Availability, Truck, Booking, Payment]) {
    assert.equal(Model.schema.options.timestamps, true, `${Model.modelName} should enable timestamps`);
  }
});

test('User schema validates roles, required fields, unique indexes, and strips password_hash in JSON', async () => {
  const validUser = new User({
    user_id: 'farm01',
    name: 'Ramesh Kulkarni',
    phone: '9845123001',
    role: 'Farmer',
    district: 'Hubli',
    password_hash: 'bcrypt$hash'
  });
  assert.equal(await getValidationError(validUser), null);
  assert.equal(validUser.user_id, 'FARM01');
  assert.equal(User.schema.path('password_hash').options.select, false);

  const json = validUser.toJSON();
  assert.equal(json.password_hash, undefined);
  assert.equal(json.__v, undefined);

  const badRole = new User({
    user_id: 'ADM01',
    name: 'Bad Role',
    phone: '9000000000',
    role: 'Admin',
    district: 'Hubli',
    password_hash: 'hash'
  });
  const err = await getValidationError(badRole);
  assert.ok(err?.errors?.role);

  assert.equal(hasIndex(User.schema, { user_id: 1 }, { unique: true }), true);
  assert.equal(hasIndex(User.schema, { phone: 1 }, { unique: true }), true);
  assert.equal(hasIndex(User.schema, { role: 1 }), true);
});

test('Facility schema validates ObjectId owner, capacity/price > 0, crops, and indexes', async () => {
  const ownerId = oid();
  const fac = new Facility({
    facility_id: 'FAC-201',
    name: 'Sahyadri Agro Cold Hub',
    location: 'Hubli',
    capacity_tonnes: 1200,
    temperature_range: '0°C to 4°C',
    price_per_tonne: 140,
    owner: ownerId,
    owner_id: 'OWN01'
  });
  assert.equal(await getValidationError(fac), null);
  assert.equal(fac.supported_crops.length, 5);

  const invalid = new Facility({
    facility_id: 'FAC-BAD',
    name: 'Invalid',
    location: 'Hubli',
    capacity_tonnes: 0,
    temperature_range: '0°C to 4°C',
    price_per_tonne: -10,
    supported_crops: []
  });
  const err = await getValidationError(invalid);
  assert.ok(err?.errors?.capacity_tonnes);
  assert.ok(err?.errors?.price_per_tonne);
  assert.ok(err?.errors?.supported_crops);
  assert.ok(err?.errors?.owner);

  assert.equal(hasIndex(Facility.schema, { facility_id: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Facility.schema, { owner: 1 }), true);
  assert.equal(hasIndex(Facility.schema, { location: 1, price_per_tonne: 1 }), true);
});

test('Availability schema validates dates, non-negative capacity, and new slot > 0 capacity', async () => {
  const facOid = oid();
  const slot = new Availability({
    availability_id: 'AVL-301',
    facility: facOid,
    facility_id: 'FAC-201',
    from_date: '2026-12-01',
    to_date: '2027-03-31',
    free_capacity_tonnes: 340
  });
  assert.equal(await getValidationError(slot), null);

  // New slot with 0 capacity should fail
  const zeroNewSlot = new Availability({
    availability_id: 'AVL-ZERO',
    facility: facOid,
    facility_id: 'FAC-201',
    from_date: '2026-12-01',
    to_date: '2027-03-31',
    free_capacity_tonnes: 0
  });
  assert.ok((await getValidationError(zeroNewSlot))?.errors?.free_capacity_tonnes);

  // Existing slot decremented to 0 capacity is valid
  zeroNewSlot.isNew = false;
  assert.equal(await getValidationError(zeroNewSlot), null);

  // Negative capacity always fails
  zeroNewSlot.free_capacity_tonnes = -5;
  assert.ok((await getValidationError(zeroNewSlot))?.errors?.free_capacity_tonnes);

  // to_date < from_date fails
  const badDates = new Availability({
    availability_id: 'AVL-BAD',
    facility: facOid,
    facility_id: 'FAC-201',
    from_date: '2026-12-10',
    to_date: '2026-12-01',
    free_capacity_tonnes: 50
  });
  assert.ok((await getValidationError(badDates))?.errors?.to_date);

  assert.equal(hasIndex(Availability.schema, { availability_id: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Availability.schema, { facility: 1, from_date: 1, to_date: 1 }), true);
});

test('Truck schema validates capacity > 0, reservation fields, and indexes', async () => {
  const trnOid = oid();
  const truck = new Truck({
    truck_id: 'ka-25-tr-4410',
    transporter: trnOid,
    transporter_id: 'trn01',
    capacity_tonnes: 12,
    route_from: 'Hubli',
    route_to: 'Bengaluru',
    contact_number: '9740011001'
  });
  assert.equal(await getValidationError(truck), null);
  assert.equal(truck.truck_id, 'KA-25-TR-4410');
  assert.equal(truck.is_available, true);
  assert.equal(truck.reserved_by_booking, null);

  truck.capacity_tonnes = -2;
  assert.ok((await getValidationError(truck))?.errors?.capacity_tonnes);

  assert.equal(hasIndex(Truck.schema, { truck_id: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Truck.schema, { route_from: 1, route_to: 1, is_available: 1 }), true);
  assert.equal(hasIndex(Truck.schema, { reserved_by_booking: 1 }), true);
});

test('Booking schema preserves historical snapshots, validates dates/status, and enforces active truck partial unique index', async () => {
  const farmerOid = oid();
  const truckOid = oid();

  // Valid historical booking even when availability and facility ObjectIds are null (deleted later)
  const historicalBooking = new Booking({
    booking_id: 'BKG-402',
    farmer: farmerOid,
    user_id: 'FARM01',
    availability: null,
    availability_id: 'AVL-302',
    facility: null,
    facility_id: 'FAC-202',
    truck: truckOid,
    truck_id: 'KA-25-TR-4410',
    crop: 'Mango',
    quantity_tonnes: 10,
    start_date: '2026-11-15',
    end_date: '2026-11-25',
    status: 'Completed',
    facility_name: 'Dharwad FreshVault Storage',
    facility_location: 'Dharwad',
    price_per_tonne: 125,
    truck_snapshot: {
      truck_id: 'KA-25-TR-4410',
      route_from: 'Hubli',
      route_to: 'Bengaluru',
      capacity_tonnes: 12
    }
  });
  assert.equal(await getValidationError(historicalBooking), null);

  const cancelledBooking = new Booking({
    booking_id: 'BKG-CAN',
    farmer: farmerOid,
    user_id: 'FARM01',
    availability_id: 'AVL-301',
    crop: 'Onion',
    quantity_tonnes: 10,
    start_date: '2026-12-10',
    end_date: '2026-12-12',
    status: 'Cancelled'
  });
  assert.equal(await getValidationError(cancelledBooking), null);

  const invalidBooking = new Booking({
    booking_id: 'BKG-BAD',
    farmer: farmerOid,
    user_id: 'FARM01',
    availability_id: 'AVL-301',
    crop: 'Onion',
    quantity_tonnes: 0,
    start_date: '2026-12-20',
    end_date: '2026-12-10',
    status: 'Archived'
  });
  const err = await getValidationError(invalidBooking);
  assert.ok(err?.errors?.quantity_tonnes);
  assert.ok(err?.errors?.end_date);
  assert.ok(err?.errors?.status);

  assert.equal(hasIndex(Booking.schema, { booking_id: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Booking.schema, { truck: 1 }, { unique: true, partial: true }), true);
});

test('Payment schema validates ObjectId refs, enums, amount >= 0, and unique booking constraints', async () => {
  const bookingOid = oid();
  const farmerOid = oid();
  const payment = new Payment({
    payment_id: 'PAY-501',
    booking: bookingOid,
    booking_id: 'BKG-402',
    farmer: farmerOid,
    user_id: 'FARM01',
    facility_name: 'Dharwad FreshVault Storage',
    bill_date: '2026-11-25',
    amount: 12500,
    payment_status: 'Pending'
  });
  assert.equal(await getValidationError(payment), null);
  assert.equal(payment.payment_method, '');
  assert.equal(payment.payment_date, null);

  payment.payment_method = 'Crypto';
  payment.payment_status = 'Refunded';
  payment.amount = -100;
  payment.payment_date = '2026/11/25';
  const err = await getValidationError(payment);
  assert.ok(err?.errors?.payment_method);
  assert.ok(err?.errors?.payment_status);
  assert.ok(err?.errors?.amount);
  assert.ok(err?.errors?.payment_date);

  assert.equal(hasIndex(Payment.schema, { payment_id: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Payment.schema, { booking: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Payment.schema, { booking_id: 1 }, { unique: true }), true);
});

test('RevokedToken schema enforces required fields, unique jti, and TTL index on expiresAt', async () => {
  assert.equal(RevokedToken.collection.collectionName, 'revoked_tokens');
  assert.equal(RevokedToken.schema.options.timestamps, true);

  const valid = new RevokedToken({
    jti: 'test-jti-123',
    expiresAt: new Date(Date.now() + 3600_000)
  });
  assert.equal(await getValidationError(valid), null);

  const missing = new RevokedToken({});
  const err = await getValidationError(missing);
  assert.ok(err?.errors?.jti);
  assert.ok(err?.errors?.expiresAt);

  assert.equal(hasIndex(RevokedToken.schema, { jti: 1 }, { unique: true }), true);
  const ttlIndex = RevokedToken.schema.indexes().find(
    ([spec, opts]) => spec.expiresAt === 1 && opts.expireAfterSeconds === 0
  );
  assert.ok(ttlIndex, 'Expected TTL index on expiresAt with expireAfterSeconds: 0');
});

test('User optional email sparse unique index & PasswordResetToken schema/TTL validation', async () => {
  const emailIdx = User.schema.indexes().find(
    ([spec, opts]) => spec.email === 1 && opts.unique === true && opts.sparse === true
  );
  assert.ok(emailIdx, 'Expected unique sparse index on User.email');

  const userWithoutEmail = new User({
    user_id: 'LEGACY01',
    name: 'Legacy User',
    phone: '9845000001',
    role: 'Farmer',
    district: 'Hubli',
    password_hash: '$2a$10$abcdefghijklmnopqrstuv'
  });
  assert.equal(await getValidationError(userWithoutEmail), null);
  assert.equal(userWithoutEmail.email, undefined);

  const userBadEmail = new User({
    user_id: 'EMAILBAD',
    name: 'Bad Email User',
    phone: '9845000002',
    email: 'not-an-email',
    role: 'Farmer',
    district: 'Hubli',
    password_hash: '$2a$10$abcdefghijklmnopqrstuv'
  });
  assert.ok((await getValidationError(userBadEmail))?.errors?.email);

  assert.equal(PasswordResetToken.collection.collectionName, 'password_reset_tokens');
  const resetDoc = new PasswordResetToken({
    user: oid(),
    user_id: 'FARM01',
    token_hash: 'sha256-hash-hex',
    expiresAt: new Date(Date.now() + 30 * 60_000)
  });
  assert.equal(await getValidationError(resetDoc), null);
  assert.equal(resetDoc.usedAt, null);
  assert.equal(resetDoc.toJSON().token_hash, undefined);

  assert.equal(hasIndex(PasswordResetToken.schema, { token_hash: 1 }, { unique: true }), true);
  const resetTtlIndex = PasswordResetToken.schema.indexes().find(
    ([spec, opts]) => spec.expiresAt === 1 && opts.expireAfterSeconds === 0
  );
  assert.ok(resetTtlIndex, 'Expected TTL index on PasswordResetToken.expiresAt with expireAfterSeconds: 0');
});
