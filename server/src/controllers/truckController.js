import { Truck } from '../models/Truck.js';
import { Booking } from '../models/Booking.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { isValidObjectId } from '../utils/validators.js';
import { sanitizePublicTruck } from '../utils/publicSanitizers.js';

const TRUCK_ID_RE = /^[A-Z0-9-]{4,24}$/;
const PHONE_RE = /^\d{10,15}$/;

function buildTruckLookup(idParam) {
  const raw = String(idParam || '').trim();
  if (!raw) {
    throw new ApiError(400, 'Truck ID is required.');
  }
  if (isValidObjectId(raw)) {
    return { $or: [{ _id: raw }, { truck_id: raw.toUpperCase() }] };
  }
  return { truck_id: raw.toUpperCase() };
}

function validateTruckPayload(body, { requireTruckId = true } = {}) {
  const data = body || {};
  let truck_id;
  if (requireTruckId) {
    truck_id = String(data.truck_id || '').trim().toUpperCase();
    if (!TRUCK_ID_RE.test(truck_id)) {
      throw new ApiError(400, 'truck_id must be 4-24 characters using letters, numbers, or hyphens.');
    }
  }

  const capacity_tonnes = Number(data.capacity_tonnes);
  if (!Number.isFinite(capacity_tonnes) || capacity_tonnes <= 0) {
    throw new ApiError(400, 'capacity_tonnes must be a valid number greater than 0.');
  }

  const route_from = String(data.route_from || '').trim();
  const route_to = String(data.route_to || '').trim();
  if (!route_from || route_from.length < 2) {
    throw new ApiError(400, 'route_from is required (at least 2 characters).');
  }
  if (!route_to || route_to.length < 2) {
    throw new ApiError(400, 'route_to is required (at least 2 characters).');
  }
  if (route_from.toLowerCase() === route_to.toLowerCase()) {
    throw new ApiError(400, 'route_from and route_to cannot be the same location.');
  }

  const contact_number = String(data.contact_number || '').trim();
  if (!PHONE_RE.test(contact_number)) {
    throw new ApiError(400, 'contact_number must contain 10 to 15 digits.');
  }

  const out = { capacity_tonnes, route_from, route_to, contact_number };
  if (requireTruckId) out.truck_id = truck_id;
  return out;
}

async function enrichTrucksWithTransporterName(trucks, UserModel) {
  if (!trucks.length) return [];
  const transporterIds = [...new Set(trucks.map((t) => t.transporter_id).filter(Boolean))];
  const users = transporterIds.length
    ? await UserModel.find({ user_id: { $in: transporterIds } })
    : [];
  const nameMap = new Map(users.map((u) => [u.user_id, u.name]));
  return trucks.map((t) => {
    const plain = typeof t.toObject === 'function' ? t.toObject() : { ...t };
    delete plain.__v;
    return {
      ...plain,
      transporter_name: nameMap.get(plain.transporter_id) || 'Verified Transporter'
    };
  });
}

async function ensureTruckNotReserved(truck, BookingModel, session) {
  if (truck.reserved_by_booking !== null && truck.reserved_by_booking !== undefined) {
    throw new ApiError(
      409,
      `Truck ${truck.truck_id} is currently reserved by an active booking.`
    );
  }
  if (truck.reserved_booking_id) {
    throw new ApiError(
      409,
      `Truck ${truck.truck_id} is currently reserved by booking ${truck.reserved_booking_id}.`
    );
  }

  const activeBooking = await BookingModel.findOne(
    {
      $or: [{ truck: truck._id }, { truck_id: truck.truck_id }],
      status: { $in: ['Requested', 'Confirmed'] }
    },
    null,
    session ? { session } : undefined
  );
  if (activeBooking) {
    throw new ApiError(
      409,
      `Truck ${truck.truck_id} is reserved by active booking ${activeBooking.booking_id}.`
    );
  }
}

export function createTruckController({
  TruckModel = Truck,
  BookingModel = Booking,
  UserModel = User,
  runTx = runInTransaction
} = {}) {
  async function listTrucks(req, res) {
    const fromFilter = String(req.query.from || '').trim().toLowerCase();
    const toFilter = String(req.query.to || '').trim().toLowerCase();
    const transporterFilter = String(req.query.transporter_id || '').trim().toUpperCase();
    const availOnly = String(req.query.availableOnly || '').toLowerCase() === 'true';
    const minCapRaw = String(req.query.minCap || '').trim();

    if (!req.user && transporterFilter) {
      throw new ApiError(401, 'Authentication required to filter by transporter_id.');
    }

    let minCap = null;
    if (minCapRaw) {
      minCap = Number(minCapRaw);
      if (!Number.isFinite(minCap) || minCap < 0) {
        throw new ApiError(400, 'minCap must be a valid non-negative number.');
      }
    }

    const dbQuery = {};
    if (transporterFilter) dbQuery.transporter_id = transporterFilter;
    if (availOnly) {
      dbQuery.is_available = true;
      dbQuery.reserved_by_booking = null;
      dbQuery.reserved_booking_id = null;
    }
    if (minCap !== null) {
      dbQuery.capacity_tonnes = { $gte: minCap };
    }

    const all = await TruckModel.find(dbQuery);
    const filtered = all.filter((t) => {
      if (fromFilter && !String(t.route_from || '').toLowerCase().includes(fromFilter)) {
        return false;
      }
      if (toFilter && !String(t.route_to || '').toLowerCase().includes(toFilter)) {
        return false;
      }
      return true;
    });

    const enriched = await enrichTrucksWithTransporterName(filtered, UserModel);
    const trucks = req.user ? enriched : enriched.map((t) => sanitizePublicTruck(t));
    res.status(200).json({ trucks });
  }

  async function listMyTrucks(req, res) {
    const myTrucks = await TruckModel.find({ transporter_id: req.user.user_id });
    const trucks = await enrichTrucksWithTransporterName(myTrucks, UserModel);
    res.status(200).json({ trucks });
  }

  async function getTruck(req, res) {
    const found = await TruckModel.findOne(buildTruckLookup(req.params.id));
    if (!found) {
      throw new ApiError(404, 'Truck not found.');
    }
    const [truck] = await enrichTrucksWithTransporterName([found], UserModel);
    res.status(200).json({ truck });
  }

  async function createTruck(req, res) {
    if (!req.user?._id || !isValidObjectId(String(req.user._id))) {
      throw new ApiError(400, 'Invalid authenticated transporter ObjectId.');
    }

    const validated = validateTruckPayload(req.body, { requireTruckId: true });
    const existing = await TruckModel.findOne({ truck_id: validated.truck_id });
    if (existing) {
      throw new ApiError(409, `Truck ID "${validated.truck_id}" already exists.`);
    }

    let created;
    try {
      created = await TruckModel.create({
        ...validated,
        transporter: req.user._id,
        transporter_id: req.user.user_id,
        is_available: true,
        reserved_by_booking: null,
        reserved_booking_id: null
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new ApiError(409, `Truck ID "${validated.truck_id}" already exists.`);
      }
      throw err;
    }

    res.status(201).json({ truck: created });
  }

  async function updateTruck(req, res) {
    const lookup = buildTruckLookup(req.params.id);
    const validated = validateTruckPayload(req.body, { requireTruckId: false });

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const existing = await TruckModel.findOne(lookup, null, opts);
      if (!existing) {
        throw new ApiError(404, 'Truck not found.');
      }
      if (existing.transporter_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only edit your own trucks.');
      }

      await ensureTruckNotReserved(existing, BookingModel, session);

      const saved = await TruckModel.findOneAndUpdate(
        {
          _id: existing._id,
          transporter_id: req.user.user_id,
          reserved_by_booking: null,
          reserved_booking_id: null
        },
        { $set: validated },
        { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
      );
      if (!saved) {
        throw new ApiError(409, 'Truck could not be updated because it was concurrently reserved or modified.');
      }
      return saved;
    });

    res.status(200).json({ truck: updated });
  }

  async function toggleAvailability(req, res) {
    const lookup = buildTruckLookup(req.params.id);

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const existing = await TruckModel.findOne(lookup, null, opts);
      if (!existing) {
        throw new ApiError(404, 'Truck not found.');
      }
      if (existing.transporter_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only update your own trucks.');
      }

      await ensureTruckNotReserved(existing, BookingModel, session);

      const saved = await TruckModel.findOneAndUpdate(
        {
          _id: existing._id,
          transporter_id: req.user.user_id,
          reserved_by_booking: null,
          reserved_booking_id: null
        },
        { $set: { is_available: !existing.is_available } },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      if (!saved) {
        throw new ApiError(409, 'Truck availability could not be changed due to a concurrent reservation.');
      }
      return saved;
    });

    res.status(200).json({ truck: updated });
  }

  async function deleteTruck(req, res) {
    const lookup = buildTruckLookup(req.params.id);

    await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const existing = await TruckModel.findOne(lookup, null, opts);
      if (!existing) {
        throw new ApiError(404, 'Truck not found.');
      }
      if (existing.transporter_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only delete your own trucks.');
      }

      await ensureTruckNotReserved(existing, BookingModel, session);

      // Preserve historical Completed/Declined bookings & truck_snapshot by detaching live ObjectId ref
      await BookingModel.updateMany(
        { $or: [{ truck: existing._id }, { truck_id: existing.truck_id }] },
        { $set: { truck: null } },
        opts
      );

      const deleted = await TruckModel.findOneAndDelete(
        {
          _id: existing._id,
          transporter_id: req.user.user_id,
          reserved_by_booking: null,
          reserved_booking_id: null
        },
        opts
      );
      if (!deleted) {
        throw new ApiError(409, 'Truck could not be deleted due to a concurrent reservation.');
      }
    });

    res.status(200).json({ ok: true, message: 'Truck deleted.' });
  }

  return {
    listTrucks,
    listMyTrucks,
    getTruck,
    createTruck,
    updateTruck,
    toggleAvailability,
    deleteTruck
  };
}
