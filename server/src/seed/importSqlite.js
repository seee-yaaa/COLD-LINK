import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import {
  User,
  Facility,
  Availability,
  Truck,
  Booking,
  Payment
} from '../models/index.js';
import { hashPassword } from '../utils/password.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SQLITE_PATH = path.resolve(__dirname, '../../../coldlink.db');

export function readSqliteSnapshot(sqlitePath = DEFAULT_SQLITE_PATH) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const users = db.prepare('SELECT user_id, name, phone, role, district FROM users').all();
    const facilities = db.prepare('SELECT * FROM facilities').all().map((f) => {
      let crops = [];
      try {
        crops = JSON.parse(f.supported_crops || '[]');
      } catch {
        crops = [];
      }
      return {
        facility_id: f.facility_id,
        name: f.name,
        location: f.location,
        latitude: String(f.latitude),
        longitude: String(f.longitude),
        capacity_tonnes: Number(f.capacity_tonnes),
        temperature_range: f.temperature_range,
        price_per_tonne: Number(f.price_per_tonne),
        supported_crops: crops.length ? crops : ['Onion', 'Mango', 'Tomato', 'Potato', 'Grapes'],
        owner_id: String(f.owner_id).toUpperCase()
      };
    });
    const availability = db.prepare('SELECT * FROM availability').all().map((a) => ({
      availability_id: a.availability_id,
      facility_id: a.facility_id,
      from_date: a.from_date,
      to_date: a.to_date,
      free_capacity_tonnes: Number(a.free_capacity_tonnes)
    }));
    const trucks = db.prepare('SELECT * FROM trucks').all().map((t) => ({
      truck_id: String(t.truck_id).toUpperCase(),
      transporter_id: String(t.transporter_id).toUpperCase(),
      capacity_tonnes: Number(t.capacity_tonnes),
      route_from: t.route_from,
      route_to: t.route_to,
      contact_number: String(t.contact_number),
      is_available: Boolean(t.is_available)
    }));
    const bookings = db.prepare('SELECT * FROM bookings').all().map((b) => ({
      booking_id: b.booking_id,
      user_id: String(b.user_id).toUpperCase(),
      availability_id: b.availability_id,
      truck_id: b.truck_id ? String(b.truck_id).toUpperCase() : null,
      crop: b.crop,
      quantity_tonnes: Number(b.quantity_tonnes),
      start_date: b.start_date,
      end_date: b.end_date,
      status: b.status,
      facility_name: b.facility_name || null,
      facility_location: b.facility_location || null,
      price_per_tonne: b.price_per_tonne !== null && b.price_per_tonne !== undefined ? Number(b.price_per_tonne) : null
    }));
    const payments = db.prepare('SELECT * FROM payments').all().map((p) => ({
      payment_id: p.payment_id,
      booking_id: p.booking_id,
      bill_date: p.bill_date,
      amount: Number(p.amount),
      payment_method: p.payment_method || '',
      payment_status: p.payment_status,
      payment_date: p.payment_date || null
    }));

    return { users, facilities, availability, trucks, bookings, payments };
  } finally {
    db.close();
  }
}

export async function importSqliteToMongo({
  sqlitePath = DEFAULT_SQLITE_PATH,
  models = {
    UserModel: User,
    FacilityModel: Facility,
    AvailabilityModel: Availability,
    TruckModel: Truck,
    BookingModel: Booking,
    PaymentModel: Payment
  },
  resetPassword = process.env.SEED_RESET_PASSWORD || '',
  nodeEnv = env.nodeEnv,
  allowProd = process.env.ALLOW_PROD_IMPORT === 'true',
  logger = console
} = {}) {
  if (nodeEnv === 'production' && !allowProd) {
    throw new Error('Refusing to run seed/import in production without ALLOW_PROD_IMPORT=true.');
  }

  const {
    UserModel,
    FacilityModel,
    AvailabilityModel,
    TruckModel,
    BookingModel,
    PaymentModel
  } = models;

  const snapshot = readSqliteSnapshot(sqlitePath);
  const summary = {
    users: { inserted: 0, skipped: 0 },
    facilities: { inserted: 0, skipped: 0 },
    availability: { inserted: 0, skipped: 0 },
    trucks: { inserted: 0, skipped: 0 },
    bookings: { inserted: 0, skipped: 0 },
    payments: { inserted: 0, skipped: 0 }
  };

  // 1. Users (never store plaintext passwords; re-hash with bcryptjs)
  const userMap = new Map();
  for (const u of snapshot.users) {
    const uid = String(u.user_id).toUpperCase();
    let doc = await UserModel.findOne({ user_id: uid });
    if (doc) {
      summary.users.skipped += 1;
    } else {
      const secretInput = resetPassword || crypto.randomBytes(24).toString('hex');
      const password_hash = await hashPassword(secretInput);
      doc = await UserModel.create({
        user_id: uid,
        name: u.name,
        phone: u.phone,
        role: u.role,
        district: u.district,
        password_hash
      });
      summary.users.inserted += 1;
    }
    userMap.set(uid, doc);
  }

  // 2. Facilities
  const facilityMap = new Map();
  for (const f of snapshot.facilities) {
    let doc = await FacilityModel.findOne({ facility_id: f.facility_id });
    if (doc) {
      summary.facilities.skipped += 1;
    } else {
      const ownerDoc = userMap.get(f.owner_id);
      if (!ownerDoc) {
        throw new Error(`Missing owner ${f.owner_id} for facility ${f.facility_id}`);
      }
      doc = await FacilityModel.create({
        ...f,
        owner: ownerDoc._id
      });
      summary.facilities.inserted += 1;
    }
    facilityMap.set(f.facility_id, doc);
  }

  // 3. Availability
  const slotMap = new Map();
  for (const s of snapshot.availability) {
    let doc = await AvailabilityModel.findOne({ availability_id: s.availability_id });
    if (doc) {
      summary.availability.skipped += 1;
    } else {
      const facDoc = facilityMap.get(s.facility_id);
      if (!facDoc) {
        throw new Error(`Missing facility ${s.facility_id} for availability ${s.availability_id}`);
      }
      doc = await AvailabilityModel.create({
        ...s,
        facility: facDoc._id
      });
      summary.availability.inserted += 1;
    }
    slotMap.set(s.availability_id, doc);
  }

  // 4. Trucks
  const truckMap = new Map();
  for (const t of snapshot.trucks) {
    let doc = await TruckModel.findOne({ truck_id: t.truck_id });
    if (doc) {
      summary.trucks.skipped += 1;
    } else {
      const trnDoc = userMap.get(t.transporter_id);
      if (!trnDoc) {
        throw new Error(`Missing transporter ${t.transporter_id} for truck ${t.truck_id}`);
      }
      doc = await TruckModel.create({
        ...t,
        transporter: trnDoc._id,
        reserved_by_booking: null,
        reserved_booking_id: null
      });
      summary.trucks.inserted += 1;
    }
    truckMap.set(t.truck_id, doc);
  }

  // 5. Bookings (preserve snapshots & sync active truck reservations)
  const bookingMap = new Map();
  for (const b of snapshot.bookings) {
    let doc = await BookingModel.findOne({ booking_id: b.booking_id });
    if (doc) {
      summary.bookings.skipped += 1;
    } else {
      const farmerDoc = userMap.get(b.user_id);
      if (!farmerDoc) {
        throw new Error(`Missing farmer ${b.user_id} for booking ${b.booking_id}`);
      }
      const slotDoc = slotMap.get(b.availability_id) || null;
      const facDoc = slotDoc ? facilityMap.get(slotDoc.facility_id) : null;
      const truckDoc = b.truck_id ? truckMap.get(b.truck_id) || null : null;
      const isActive = b.status === 'Requested' || b.status === 'Confirmed';

      doc = await BookingModel.create({
        booking_id: b.booking_id,
        farmer: farmerDoc._id,
        user_id: b.user_id,
        availability: slotDoc ? slotDoc._id : null,
        availability_id: b.availability_id,
        facility: facDoc ? facDoc._id : null,
        facility_id: facDoc ? facDoc.facility_id : null,
        truck: truckDoc ? truckDoc._id : null,
        truck_id: b.truck_id,
        crop: b.crop,
        quantity_tonnes: b.quantity_tonnes,
        start_date: b.start_date,
        end_date: b.end_date,
        status: b.status,
        capacity_deducted: b.status === 'Confirmed' || b.status === 'Completed',
        truck_reserved: Boolean(isActive && truckDoc),
        facility_name: b.facility_name || (facDoc ? facDoc.name : null),
        facility_location: b.facility_location || (facDoc ? facDoc.location : null),
        price_per_tonne: b.price_per_tonne ?? (facDoc ? facDoc.price_per_tonne : null),
        truck_snapshot: truckDoc
          ? {
              truck_id: truckDoc.truck_id,
              route_from: truckDoc.route_from,
              route_to: truckDoc.route_to,
              capacity_tonnes: truckDoc.capacity_tonnes
            }
          : null
      });

      if (isActive && truckDoc) {
        await TruckModel.findOneAndUpdate(
          { _id: truckDoc._id, reserved_by_booking: null },
          {
            $set: {
              reserved_by_booking: doc._id,
              reserved_booking_id: doc.booking_id,
              is_available: false
            }
          }
        );
      }

      summary.bookings.inserted += 1;
    }
    bookingMap.set(b.booking_id, doc);
  }

  // 6. Payments
  for (const p of snapshot.payments) {
    const existing = await PaymentModel.findOne({ payment_id: p.payment_id });
    if (existing) {
      summary.payments.skipped += 1;
    } else {
      const bkgDoc = bookingMap.get(p.booking_id);
      if (!bkgDoc) {
        throw new Error(`Missing booking ${p.booking_id} for payment ${p.payment_id}`);
      }
      await PaymentModel.create({
        payment_id: p.payment_id,
        booking: bkgDoc._id,
        booking_id: p.booking_id,
        farmer: bkgDoc.farmer,
        user_id: bkgDoc.user_id,
        facility: bkgDoc.facility || null,
        facility_name: bkgDoc.facility_name || 'Cold Storage',
        bill_date: p.bill_date,
        amount: p.amount,
        payment_method: p.payment_method,
        payment_status: p.payment_status,
        payment_date: p.payment_date
      });
      summary.payments.inserted += 1;
    }
  }

  logger.info('SQLite-to-MongoDB import summary:', JSON.stringify(summary));
  return summary;
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCliEntry) {
  (async () => {
    try {
      await connectDB(env.mongoUri);
      await importSqliteToMongo();
    } catch (err) {
      console.error(`Seed/import failed: ${err.message}`);
      process.exitCode = 1;
    } finally {
      await disconnectDB();
    }
  })();
}
