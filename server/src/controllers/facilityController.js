import { Facility } from '../models/Facility.js';
import { Availability } from '../models/Availability.js';
import { Booking } from '../models/Booking.js';
import { ApiError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { generateId, isValidObjectId, validateCoordinates } from '../utils/validators.js';
import { sanitizePublicFacility } from '../utils/publicSanitizers.js';

function buildFacilityLookup(idParam) {
  const id = String(idParam || '').trim();
  if (!id) {
    throw new ApiError(400, 'Facility ID is required.');
  }
  if (isValidObjectId(id)) {
    return { $or: [{ _id: id }, { facility_id: id }] };
  }
  return { facility_id: id };
}

function validateFacilityPayload(body) {
  const data = body || {};
  const name = String(data.name || '').trim();
  const location = String(data.location || '').trim();
  const temperature_range = String(data.temperature_range || '').trim();

  if (!name || name.length < 2) {
    throw new ApiError(400, 'Facility name is required (at least 2 characters).');
  }
  if (!location) {
    throw new ApiError(400, 'Facility location is required.');
  }
  if (!temperature_range) {
    throw new ApiError(400, 'Temperature range is required.');
  }

  const coords = validateCoordinates(data.latitude, data.longitude);
  if (!coords.ok) {
    throw new ApiError(400, coords.error);
  }

  const capacity_tonnes = Number(data.capacity_tonnes);
  if (!Number.isFinite(capacity_tonnes) || capacity_tonnes <= 0) {
    throw new ApiError(400, 'capacity_tonnes must be a valid number greater than 0.');
  }

  const price_per_tonne = Number(data.price_per_tonne);
  if (!Number.isFinite(price_per_tonne) || price_per_tonne <= 0) {
    throw new ApiError(400, 'price_per_tonne must be a valid number greater than 0.');
  }

  if (!Array.isArray(data.supported_crops) || data.supported_crops.length === 0) {
    throw new ApiError(400, 'supported_crops must be a non-empty array of crop names.');
  }

  const normalizedCrops = [];
  const seen = new Set();
  for (const item of data.supported_crops) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new ApiError(400, 'Each supported crop must be a non-empty string.');
    }
    const clean = item.trim();
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalizedCrops.push(clean);
    }
  }

  return {
    name,
    location,
    latitude: coords.latitude,
    longitude: coords.longitude,
    capacity_tonnes,
    temperature_range,
    price_per_tonne,
    supported_crops: normalizedCrops
  };
}

export function createFacilityController({
  FacilityModel = Facility,
  AvailabilityModel = Availability,
  BookingModel = Booking,
  runTx = runInTransaction
} = {}) {
  async function listFacilities(req, res) {
    const locationFilter = String(req.query.location || '').trim().toLowerCase();
    const cropFilter = String(req.query.crop || '').trim().toLowerCase();
    const ownerFilter = String(req.query.owner_id || '').trim().toUpperCase();
    const maxPriceRaw = String(req.query.maxPrice || '').trim();

    if (!req.user && ownerFilter) {
      throw new ApiError(401, 'Authentication required to filter by owner_id.');
    }

    let maxPrice = null;
    if (maxPriceRaw) {
      maxPrice = Number(maxPriceRaw);
      if (!Number.isFinite(maxPrice) || maxPrice <= 0) {
        throw new ApiError(400, 'maxPrice must be a valid number greater than 0.');
      }
    }

    const dbQuery = {};
    if (ownerFilter) {
      dbQuery.owner_id = ownerFilter;
    }
    if (maxPrice !== null) {
      dbQuery.price_per_tonne = { $lte: maxPrice };
    }

    const all = await FacilityModel.find(dbQuery);
    const filtered = all.filter((f) => {
      if (locationFilter && !String(f.location || '').toLowerCase().includes(locationFilter)) {
        return false;
      }
      if (cropFilter) {
        const crops = Array.isArray(f.supported_crops) ? f.supported_crops : [];
        if (!crops.some((c) => String(c).toLowerCase() === cropFilter)) {
          return false;
        }
      }
      return true;
    });

    const facilities = req.user ? filtered : filtered.map(sanitizePublicFacility);
    res.status(200).json({ facilities });
  }

  async function getFacility(req, res) {
    const filter = buildFacilityLookup(req.params.id);
    const found = await FacilityModel.findOne(filter);
    if (!found) {
      throw new ApiError(404, 'Facility not found.');
    }
    const facility = req.user ? found : sanitizePublicFacility(found);
    res.status(200).json({ facility });
  }

  async function createFacility(req, res) {
    if (!req.user?._id || !isValidObjectId(String(req.user._id))) {
      throw new ApiError(400, 'Invalid authenticated owner ObjectId.');
    }

    const validated = validateFacilityPayload(req.body);
    const facility_id = generateId('FAC');

    const created = await FacilityModel.create({
      facility_id,
      ...validated,
      owner: req.user._id,
      owner_id: req.user.user_id
    });

    res.status(201).json({ facility: created });
  }

  async function updateFacility(req, res) {
    const filter = buildFacilityLookup(req.params.id);
    const validated = validateFacilityPayload(req.body);

    const updated = await runTx(async (session) => {
      const existing = await FacilityModel.findOne(filter, null, session ? { session } : undefined);
      if (!existing) {
        throw new ApiError(404, 'Facility not found.');
      }
      if (existing.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only update your own facilities.');
      }

      const slots = await AvailabilityModel.find(
        { facility: existing._id },
        null,
        session ? { session } : undefined
      );
      const maxSlotCap = slots.reduce(
        (max, s) => Math.max(max, Number(s.free_capacity_tonnes || 0)),
        0
      );
      if (validated.capacity_tonnes < maxSlotCap) {
        throw new ApiError(
          409,
          `Cannot reduce facility capacity (${validated.capacity_tonnes} MT) below existing availability slot capacity (${maxSlotCap} MT).`
        );
      }

      const saved = await FacilityModel.findOneAndUpdate(
        { _id: existing._id, owner_id: req.user.user_id },
        { $set: validated },
        { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
      );
      if (!saved) {
        throw new ApiError(409, 'Facility update conflicted with a concurrent modification.');
      }
      return saved;
    });

    res.status(200).json({ facility: updated });
  }

  async function deleteFacility(req, res) {
    const filter = buildFacilityLookup(req.params.id);

    await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const existing = await FacilityModel.findOne(filter, null, opts);
      if (!existing) {
        throw new ApiError(404, 'Facility not found.');
      }
      if (existing.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only delete your own facilities.');
      }

      const slots = await AvailabilityModel.find({ facility: existing._id }, null, opts);
      const slotIds = slots.map((s) => s.availability_id);

      const bookingMatch = {
        $or: [
          { facility: existing._id },
          ...(slotIds.length ? [{ availability_id: { $in: slotIds } }] : [])
        ]
      };

      const activeBooking = await BookingModel.findOne(
        { ...bookingMatch, status: { $in: ['Requested', 'Confirmed'] } },
        null,
        opts
      );
      if (activeBooking) {
        throw new ApiError(409, 'Cannot delete facility while it has Requested or Confirmed bookings.');
      }

      // Preserve historical Completed/Declined bookings & snapshots by detaching live ObjectId refs
      await BookingModel.updateMany(
        bookingMatch,
        { $set: { facility: null, availability: null } },
        opts
      );

      await AvailabilityModel.deleteMany({ facility: existing._id }, opts);

      const deleted = await FacilityModel.findOneAndDelete(
        { _id: existing._id, owner_id: req.user.user_id },
        opts
      );
      if (!deleted) {
        throw new ApiError(409, 'Facility could not be deleted due to a concurrent change.');
      }
    });

    res.status(200).json({ ok: true, message: 'Facility deleted.' });
  }

  return {
    listFacilities,
    getFacility,
    createFacility,
    updateFacility,
    deleteFacility
  };
}
