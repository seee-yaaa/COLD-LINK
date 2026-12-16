import { Facility } from '../models/Facility.js';
import { Availability } from '../models/Availability.js';
import { Booking } from '../models/Booking.js';
import { ApiError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { generateId, isValidIsoDate, isValidObjectId } from '../utils/validators.js';
import { sanitizePublicAvailability } from '../utils/publicSanitizers.js';

function buildSlotLookup(idParam) {
  const id = String(idParam || '').trim();
  if (!id) {
    throw new ApiError(400, 'Availability slot ID is required.');
  }
  if (isValidObjectId(id)) {
    return { $or: [{ _id: id }, { availability_id: id }] };
  }
  return { availability_id: id };
}

function buildFacilityLookupFromBody(body) {
  const rawFacilityObjId = body?.facility !== undefined && body?.facility !== null
    ? String(body.facility).trim()
    : '';
  const rawFacilityId = body?.facility_id !== undefined && body?.facility_id !== null
    ? String(body.facility_id).trim()
    : '';

  if (rawFacilityObjId) {
    if (!isValidObjectId(rawFacilityObjId)) {
      throw new ApiError(400, 'Invalid facility ObjectId reference.');
    }
    return { _id: rawFacilityObjId };
  }
  if (rawFacilityId) {
    if (isValidObjectId(rawFacilityId)) {
      return { $or: [{ _id: rawFacilityId }, { facility_id: rawFacilityId }] };
    }
    return { facility_id: rawFacilityId };
  }
  throw new ApiError(400, 'Facility reference (facility or facility_id) is required.');
}

export function createAvailabilityController({
  FacilityModel = Facility,
  AvailabilityModel = Availability,
  BookingModel = Booking,
  runTx = runInTransaction
} = {}) {
  async function listAvailability(req, res) {
    const facilityParam = String(req.params.id || req.query.facility_id || '').trim();
    const facilityObjIdParam = String(req.query.facility || '').trim();
    const fromDate = String(req.query.from_date || '').trim();
    const toDate = String(req.query.to_date || '').trim();
    const minCapRaw = String(req.query.minCapacity || '').trim();

    if (facilityObjIdParam) {
      if (!req.user) {
        throw new ApiError(401, 'Authentication required to filter by internal facility ObjectId.');
      }
      if (!isValidObjectId(facilityObjIdParam)) {
        throw new ApiError(400, 'Invalid facility ObjectId query parameter.');
      }
    }
    if (fromDate && !isValidIsoDate(fromDate)) {
      throw new ApiError(400, 'from_date must be a valid date in YYYY-MM-DD format.');
    }
    if (toDate && !isValidIsoDate(toDate)) {
      throw new ApiError(400, 'to_date must be a valid date in YYYY-MM-DD format.');
    }
    if (fromDate && toDate && toDate < fromDate) {
      throw new ApiError(400, 'to_date must be on or after from_date.');
    }

    let minCap = null;
    if (minCapRaw) {
      minCap = Number(minCapRaw);
      if (!Number.isFinite(minCap) || minCap < 0) {
        throw new ApiError(400, 'minCapacity must be a valid non-negative number.');
      }
    }

    const dbQuery = {};
    if (facilityObjIdParam) {
      dbQuery.facility = facilityObjIdParam;
    } else if (facilityParam) {
      if (isValidObjectId(facilityParam)) {
        dbQuery.$or = [{ facility: facilityParam }, { facility_id: facilityParam }];
      } else {
        dbQuery.facility_id = facilityParam;
      }
    }
    if (minCap !== null) {
      dbQuery.free_capacity_tonnes = { $gte: minCap };
    }

    const slots = await AvailabilityModel.find(dbQuery);
    const filtered = slots.filter((s) => {
      if (fromDate && s.from_date > fromDate) return false;
      if (toDate && s.to_date < toDate) return false;
      return true;
    });

    const availability = req.user ? filtered : filtered.map(sanitizePublicAvailability);
    res.status(200).json({ availability });
  }

  async function getAvailability(req, res) {
    const found = await AvailabilityModel.findOne(buildSlotLookup(req.params.id));
    if (!found) {
      throw new ApiError(404, 'Availability slot not found.');
    }
    const slot = req.user ? found : sanitizePublicAvailability(found);
    res.status(200).json({ slot });
  }

  async function createAvailability(req, res) {
    const body = req.body || {};
    const facLookup = buildFacilityLookupFromBody(body);
    const from_date = String(body.from_date || '').trim();
    const to_date = String(body.to_date || '').trim();
    const free_capacity_tonnes = Number(body.free_capacity_tonnes);

    if (!isValidIsoDate(from_date) || !isValidIsoDate(to_date)) {
      throw new ApiError(400, 'from_date and to_date must be valid dates in YYYY-MM-DD format.');
    }
    if (to_date < from_date) {
      throw new ApiError(400, 'to_date must be on or after from_date.');
    }
    if (!Number.isFinite(free_capacity_tonnes) || free_capacity_tonnes <= 0) {
      throw new ApiError(400, 'free_capacity_tonnes must be a valid number greater than 0.');
    }

    const created = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const facility = await FacilityModel.findOne(facLookup, null, opts);
      if (!facility) {
        throw new ApiError(404, 'Target facility not found.');
      }
      if (facility.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only publish availability slots for your own facilities.');
      }
      if (free_capacity_tonnes > Number(facility.capacity_tonnes)) {
        throw new ApiError(
          400,
          `free_capacity_tonnes (${free_capacity_tonnes} MT) cannot exceed facility total capacity (${facility.capacity_tonnes} MT).`
        );
      }

      const overlapping = await AvailabilityModel.findOne(
        {
          facility: facility._id,
          from_date: { $lte: to_date },
          to_date: { $gte: from_date }
        },
        null,
        opts
      );
      if (overlapping) {
        throw new ApiError(
          409,
          `Availability dates overlap with existing slot ${overlapping.availability_id} (${overlapping.from_date} to ${overlapping.to_date}).`
        );
      }

      const payload = {
        availability_id: generateId('AVL'),
        facility: facility._id,
        facility_id: facility.facility_id,
        from_date,
        to_date,
        free_capacity_tonnes
      };

      if (session) {
        const docs = await AvailabilityModel.create([payload], { session });
        return docs[0];
      }
      return AvailabilityModel.create(payload);
    });

    res.status(201).json({ slot: created });
  }

  async function updateAvailability(req, res) {
    const slotLookup = buildSlotLookup(req.params.id);
    const body = req.body || {};

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const existing = await AvailabilityModel.findOne(slotLookup, null, opts);
      if (!existing) {
        throw new ApiError(404, 'Availability slot not found.');
      }

      const facility = await FacilityModel.findOne({ _id: existing.facility }, null, opts);
      if (!facility) {
        throw new ApiError(404, 'Parent facility not found.');
      }
      if (facility.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only update availability slots for your own facilities.');
      }

      const from_date = body.from_date !== undefined ? String(body.from_date).trim() : existing.from_date;
      const to_date = body.to_date !== undefined ? String(body.to_date).trim() : existing.to_date;
      const free_capacity_tonnes = body.free_capacity_tonnes !== undefined
        ? Number(body.free_capacity_tonnes)
        : Number(existing.free_capacity_tonnes);

      if (!isValidIsoDate(from_date) || !isValidIsoDate(to_date)) {
        throw new ApiError(400, 'from_date and to_date must be valid dates in YYYY-MM-DD format.');
      }
      if (to_date < from_date) {
        throw new ApiError(400, 'to_date must be on or after from_date.');
      }
      if (!Number.isFinite(free_capacity_tonnes) || free_capacity_tonnes < 0) {
        throw new ApiError(400, 'free_capacity_tonnes must be a valid non-negative number.');
      }
      if (free_capacity_tonnes > Number(facility.capacity_tonnes)) {
        throw new ApiError(
          400,
          `free_capacity_tonnes (${free_capacity_tonnes} MT) cannot exceed facility total capacity (${facility.capacity_tonnes} MT).`
        );
      }

      const overlapping = await AvailabilityModel.findOne(
        {
          facility: facility._id,
          _id: { $ne: existing._id },
          from_date: { $lte: to_date },
          to_date: { $gte: from_date }
        },
        null,
        opts
      );
      if (overlapping) {
        throw new ApiError(
          409,
          `Availability dates overlap with existing slot ${overlapping.availability_id} (${overlapping.from_date} to ${overlapping.to_date}).`
        );
      }

      // Ensure active bookings on this slot still fit within updated dates
      const activeBookings = await BookingModel.find(
        {
          $or: [{ availability: existing._id }, { availability_id: existing.availability_id }],
          status: { $in: ['Requested', 'Confirmed'] }
        },
        null,
        opts
      );
      const conflict = activeBookings.find(
        (b) => b.start_date < from_date || b.end_date > to_date
      );
      if (conflict) {
        throw new ApiError(
          409,
          `Cannot shrink dates outside active booking ${conflict.booking_id} (${conflict.start_date} to ${conflict.end_date}).`
        );
      }

      const saved = await AvailabilityModel.findOneAndUpdate(
        { _id: existing._id, facility: facility._id },
        { $set: { from_date, to_date, free_capacity_tonnes } },
        { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
      );
      if (!saved) {
        throw new ApiError(409, 'Availability slot update conflicted with a concurrent modification.');
      }
      return saved;
    });

    res.status(200).json({ slot: updated });
  }

  async function deleteAvailability(req, res) {
    const slotLookup = buildSlotLookup(req.params.id);

    await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const existing = await AvailabilityModel.findOne(slotLookup, null, opts);
      if (!existing) {
        throw new ApiError(404, 'Availability slot not found.');
      }

      const facility = await FacilityModel.findOne({ _id: existing.facility }, null, opts);
      if (!facility) {
        throw new ApiError(404, 'Parent facility not found.');
      }
      if (facility.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only remove availability slots from your own facilities.');
      }

      const bookingMatch = {
        $or: [{ availability: existing._id }, { availability_id: existing.availability_id }]
      };
      const activeBooking = await BookingModel.findOne(
        { ...bookingMatch, status: { $in: ['Requested', 'Confirmed'] } },
        null,
        opts
      );
      if (activeBooking) {
        throw new ApiError(409, 'Cannot remove slot while it has Requested or Confirmed bookings.');
      }

      await BookingModel.updateMany(
        bookingMatch,
        { $set: { availability: null } },
        opts
      );

      const deleted = await AvailabilityModel.findOneAndDelete({ _id: existing._id }, opts);
      if (!deleted) {
        throw new ApiError(409, 'Availability slot could not be deleted due to a concurrent change.');
      }
    });

    res.status(200).json({ ok: true, message: 'Availability slot removed.' });
  }

  return {
    listAvailability,
    getAvailability,
    createAvailability,
    updateAvailability,
    deleteAvailability
  };
}
