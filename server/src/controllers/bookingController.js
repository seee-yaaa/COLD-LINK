import mongoose from 'mongoose';
import { Booking } from '../models/Booking.js';
import { Availability } from '../models/Availability.js';
import { Facility } from '../models/Facility.js';
import { Truck } from '../models/Truck.js';
import { Payment } from '../models/Payment.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { daysBetween, generateId, isValidIsoDate, isValidObjectId } from '../utils/validators.js';
import { releaseTruckReservation, reserveTruckForBooking } from '../services/truckReservation.js';

function buildBookingLookup(idParam) {
  const raw = String(idParam || '').trim();
  if (!raw) {
    throw new ApiError(400, 'Booking ID is required.');
  }
  if (isValidObjectId(raw)) {
    return { $or: [{ _id: raw }, { booking_id: raw }] };
  }
  return { booking_id: raw };
}

function buildSlotLookupFromBody(body) {
  const rawObjId = body?.availability !== undefined && body?.availability !== null
    ? String(body.availability).trim()
    : '';
  const rawSlotId = body?.availability_id !== undefined && body?.availability_id !== null
    ? String(body.availability_id).trim()
    : '';

  if (rawObjId) {
    if (!isValidObjectId(rawObjId)) {
      throw new ApiError(400, 'Invalid availability ObjectId reference.');
    }
    return { _id: rawObjId };
  }
  if (rawSlotId) {
    if (isValidObjectId(rawSlotId)) {
      return { $or: [{ _id: rawSlotId }, { availability_id: rawSlotId }] };
    }
    return { availability_id: rawSlotId };
  }
  throw new ApiError(400, 'Availability slot reference (availability or availability_id) is required.');
}

function buildTruckLookupFromBody(body) {
  const rawObjId = body?.truck !== undefined && body?.truck !== null
    ? String(body.truck).trim()
    : '';
  const rawTruckId = body?.truck_id !== undefined && body?.truck_id !== null
    ? String(body.truck_id).trim()
    : '';

  if (rawObjId) {
    if (!isValidObjectId(rawObjId)) {
      throw new ApiError(400, 'Invalid truck ObjectId reference.');
    }
    return { _id: rawObjId };
  }
  if (rawTruckId) {
    if (isValidObjectId(rawTruckId)) {
      return { $or: [{ _id: rawTruckId }, { truck_id: rawTruckId.toUpperCase() }] };
    }
    return { truck_id: rawTruckId.toUpperCase() };
  }
  return null;
}

function toPlain(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete plain.__v;
  return plain;
}

export function createBookingController({
  BookingModel = Booking,
  AvailabilityModel = Availability,
  FacilityModel = Facility,
  TruckModel = Truck,
  PaymentModel = Payment,
  UserModel = User,
  runTx = runInTransaction
} = {}) {
  async function resolveBookingFacility(booking, opts) {
    if (booking.facility) {
      const fac = await FacilityModel.findOne({ _id: booking.facility }, null, opts);
      if (fac) return fac;
    }
    if (booking.facility_id) {
      const fac = await FacilityModel.findOne({ facility_id: booking.facility_id }, null, opts);
      if (fac) return fac;
    }
    const slot = booking.availability
      ? await AvailabilityModel.findOne({ _id: booking.availability }, null, opts)
      : await AvailabilityModel.findOne({ availability_id: booking.availability_id }, null, opts);
    if (!slot) return null;
    return FacilityModel.findOne({ _id: slot.facility }, null, opts);
  }

  async function enrichFarmerBookings(bookings) {
    if (!bookings.length) return [];
    const bookingIds = bookings.map((b) => b.booking_id);
    const payments = await PaymentModel.find({ booking_id: { $in: bookingIds } });
    const payMap = new Map(payments.map((p) => [p.booking_id, p]));

    const truckIds = [...new Set(bookings.map((b) => b.truck_id).filter(Boolean))];
    const trucks = truckIds.length ? await TruckModel.find({ truck_id: { $in: truckIds } }) : [];
    const truckMap = new Map(trucks.map((t) => [t.truck_id, t]));

    return bookings.map((b) => {
      const plain = toPlain(b);
      const payment = payMap.get(plain.booking_id) || null;
      const truck = plain.truck_snapshot || (plain.truck_id ? truckMap.get(plain.truck_id) : null);
      const truckInfo = truck
        ? `${truck.truck_id} (${truck.route_from} → ${truck.route_to})`
        : (plain.truck_id || 'Self / None');

      return {
        ...plain,
        facility_name: plain.facility_name || 'Unknown Facility',
        facility_location: plain.facility_location || '',
        price_per_tonne: plain.price_per_tonne ?? 0,
        payment_status: payment ? payment.payment_status : '—',
        payment_id: payment ? payment.payment_id : null,
        truck_info: truckInfo
      };
    });
  }

  async function createBooking(req, res) {
    if (!req.user?._id || !isValidObjectId(String(req.user._id))) {
      throw new ApiError(400, 'Invalid authenticated farmer ObjectId.');
    }

    const body = req.body || {};
    const slotLookup = buildSlotLookupFromBody(body);
    const truckLookup = buildTruckLookupFromBody(body);

    const rawFacObjId = body.facility !== undefined && body.facility !== null ? String(body.facility).trim() : '';
    const rawFacId = body.facility_id !== undefined && body.facility_id !== null ? String(body.facility_id).trim() : '';
    if (rawFacObjId && !isValidObjectId(rawFacObjId)) {
      throw new ApiError(400, 'Invalid facility ObjectId reference.');
    }

    const crop = String(body.crop || '').trim();
    const quantity_tonnes = Number(body.quantity_tonnes);
    const start_date = String(body.start_date || '').trim();
    const end_date = String(body.end_date || '').trim();

    if (!crop) {
      throw new ApiError(400, 'Crop is required.');
    }
    if (!Number.isFinite(quantity_tonnes) || quantity_tonnes <= 0) {
      throw new ApiError(400, 'quantity_tonnes must be a valid number greater than 0.');
    }
    if (!isValidIsoDate(start_date) || !isValidIsoDate(end_date)) {
      throw new ApiError(400, 'start_date and end_date must be valid dates in YYYY-MM-DD format.');
    }
    if (end_date < start_date) {
      throw new ApiError(400, 'end_date must be on or after start_date.');
    }

    const booking = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const slot = await AvailabilityModel.findOne(slotLookup, null, opts);
      if (!slot) {
        throw new ApiError(404, 'Selected availability slot not found.');
      }

      const facility = await FacilityModel.findOne({ _id: slot.facility }, null, opts);
      if (!facility) {
        throw new ApiError(404, 'Parent cold storage facility not found.');
      }

      if (rawFacObjId && String(facility._id) !== rawFacObjId) {
        throw new ApiError(400, 'Availability slot does not belong to the specified facility.');
      }
      if (rawFacId && facility.facility_id !== rawFacId) {
        throw new ApiError(400, 'Availability slot does not belong to the specified facility_id.');
      }

      if (start_date < slot.from_date) {
        throw new ApiError(400, `start_date must be on or after ${slot.from_date}.`);
      }
      if (end_date > slot.to_date) {
        throw new ApiError(400, `end_date must be on or before ${slot.to_date}.`);
      }

      const crops = Array.isArray(facility.supported_crops) ? facility.supported_crops : [];
      const matchedCrop = crops.find((c) => String(c).toLowerCase() === crop.toLowerCase());
      if (!matchedCrop) {
        throw new ApiError(400, `Crop "${crop}" is not supported by ${facility.name}.`);
      }

      // Atomic conditional capacity deduction prevents two concurrent bookings from over-allocating
      const updatedSlot = await AvailabilityModel.findOneAndUpdate(
        {
          _id: slot._id,
          free_capacity_tonnes: { $gte: quantity_tonnes }
        },
        { $inc: { free_capacity_tonnes: -quantity_tonnes } },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      if (!updatedSlot) {
        throw new ApiError(
          409,
          `Insufficient free capacity (${slot.free_capacity_tonnes} MT left) in slot ${slot.availability_id}.`
        );
      }

      const bookingObjectId = new mongoose.Types.ObjectId();
      const booking_id = generateId('BKG');
      let reservedTruck = null;

      try {
        if (truckLookup) {
          reservedTruck = await reserveTruckForBooking({
            truckLookup,
            bookingObjectId,
            bookingId: booking_id,
            requiredCapacity: quantity_tonnes,
            TruckModel,
            BookingModel,
            session
          });
        }

        const payload = {
          _id: bookingObjectId,
          booking_id,
          farmer: req.user._id,
          user_id: req.user.user_id,
          availability: slot._id,
          availability_id: slot.availability_id,
          facility: facility._id,
          facility_id: facility.facility_id,
          truck: reservedTruck ? reservedTruck._id : null,
          truck_id: reservedTruck ? reservedTruck.truck_id : null,
          crop: matchedCrop,
          quantity_tonnes,
          start_date,
          end_date,
          status: 'Requested',
          capacity_deducted: true,
          truck_reserved: Boolean(reservedTruck),
          facility_name: facility.name,
          facility_location: facility.location,
          price_per_tonne: Number(facility.price_per_tonne),
          truck_snapshot: reservedTruck
            ? {
                truck_id: reservedTruck.truck_id,
                route_from: reservedTruck.route_from,
                route_to: reservedTruck.route_to,
                capacity_tonnes: Number(reservedTruck.capacity_tonnes)
              }
            : null
        };

        if (session) {
          const docs = await BookingModel.create([payload], { session });
          return docs[0];
        }
        return await BookingModel.create(payload);
      } catch (err) {
        // Explicit compensation rollback when running without multi-doc replica-set session
        if (!session) {
          await AvailabilityModel.findOneAndUpdate(
            { _id: slot._id },
            { $inc: { free_capacity_tonnes: quantity_tonnes } }
          );
          if (reservedTruck) {
            await releaseTruckReservation({
              truckObjectId: reservedTruck._id,
              bookingId: booking_id,
              TruckModel
            });
          }
        }
        throw err;
      }
    });

    res.status(201).json({ booking: toPlain(booking) });
  }

  async function listMyBookings(req, res) {
    const raw = await BookingModel.find({ user_id: req.user.user_id });
    const sorted = [...raw].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const bookings = await enrichFarmerBookings(sorted);
    res.status(200).json({ bookings });
  }

  async function listOwnerBookings(req, res) {
    const myFacilities = await FacilityModel.find({ owner_id: req.user.user_id });
    const myFacIds = myFacilities.map((f) => f._id);
    const myFacStringIds = myFacilities.map((f) => f.facility_id);

    if (!myFacIds.length) {
      return res.status(200).json({ bookings: [] });
    }

    const mySlots = await AvailabilityModel.find({ facility: { $in: myFacIds } });
    const mySlotIds = mySlots.map((s) => s.availability_id);

    const bookings = await BookingModel.find({
      $or: [
        { facility: { $in: myFacIds } },
        { facility_id: { $in: myFacStringIds } },
        ...(mySlotIds.length ? [{ availability_id: { $in: mySlotIds } }] : [])
      ]
    });

    const farmerIds = [...new Set(bookings.map((b) => b.user_id).filter(Boolean))];
    const farmers = farmerIds.length ? await UserModel.find({ user_id: { $in: farmerIds } }) : [];
    const farmerMap = new Map(farmers.map((u) => [u.user_id, u]));

    const enriched = bookings
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map((b) => {
        const plain = toPlain(b);
        const farmer = farmerMap.get(plain.user_id);
        return {
          ...plain,
          farmer_name: farmer ? farmer.name : plain.user_id,
          farmer_phone: farmer ? farmer.phone : ''
        };
      });

    return res.status(200).json({ bookings: enriched });
  }

  async function getOwnerDashboard(req, res) {
    const facilities = await FacilityModel.find({ owner_id: req.user.user_id });
    const myFacIds = facilities.map((f) => f._id);
    const myFacStringIds = facilities.map((f) => f.facility_id);

    const availability = myFacIds.length
      ? await AvailabilityModel.find({ facility: { $in: myFacIds } })
      : [];
    const mySlotIds = availability.map((s) => s.availability_id);

    let bookings = [];
    if (myFacIds.length) {
      const rawBookings = await BookingModel.find({
        $or: [
          { facility: { $in: myFacIds } },
          { facility_id: { $in: myFacStringIds } },
          ...(mySlotIds.length ? [{ availability_id: { $in: mySlotIds } }] : [])
        ]
      });
      const farmerIds = [...new Set(rawBookings.map((b) => b.user_id).filter(Boolean))];
      const farmers = farmerIds.length ? await UserModel.find({ user_id: { $in: farmerIds } }) : [];
      const farmerMap = new Map(farmers.map((u) => [u.user_id, u]));
      bookings = rawBookings
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .map((b) => {
          const plain = toPlain(b);
          const farmer = farmerMap.get(plain.user_id);
          return {
            ...plain,
            farmer_name: farmer ? farmer.name : plain.user_id,
            farmer_phone: farmer ? farmer.phone : ''
          };
        });
    }

    res.status(200).json({ facilities, availability, bookings });
  }

  async function getBookingById(req, res) {
    const booking = await BookingModel.findOne(buildBookingLookup(req.params.id));
    if (!booking) {
      throw new ApiError(404, 'Booking not found.');
    }

    if (req.user.role === 'Farmer') {
      if (booking.user_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only view your own bookings.');
      }
      const [enriched] = await enrichFarmerBookings([booking]);
      return res.status(200).json({ booking: enriched });
    }

    if (req.user.role === 'Owner') {
      const fac = await resolveBookingFacility(booking);
      if (!fac || fac.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only view bookings for your own facilities.');
      }
      return res.status(200).json({ booking: toPlain(booking) });
    }

    if (req.user.role === 'Transporter') {
      if (!booking.truck_id) {
        throw new ApiError(403, 'You do not have permission to view this booking.');
      }
      const truck = await TruckModel.findOne({ truck_id: booking.truck_id });
      if (!truck || truck.transporter_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only view bookings assigned to your trucks.');
      }
      return res.status(200).json({ booking: toPlain(booking) });
    }

    throw new ApiError(403, 'You do not have permission to view this booking.');
  }

  async function confirmBooking(req, res) {
    const lookup = buildBookingLookup(req.params.id);

    const result = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const booking = await BookingModel.findOne(lookup, null, opts);
      if (!booking) {
        throw new ApiError(404, 'Booking not found.');
      }

      const facility = await resolveBookingFacility(booking, opts);
      if (!facility || facility.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only manage bookings for your own facilities.');
      }

      if (booking.status !== 'Requested') {
        throw new ApiError(409, `Cannot confirm a booking in '${booking.status}' state.`);
      }

      let deductedHere = false;
      if (!booking.capacity_deducted) {
        const slotLookup = booking.availability
          ? { _id: booking.availability }
          : { availability_id: booking.availability_id };
        const slot = await AvailabilityModel.findOneAndUpdate(
          { ...slotLookup, free_capacity_tonnes: { $gte: Number(booking.quantity_tonnes) } },
          { $inc: { free_capacity_tonnes: -Number(booking.quantity_tonnes) } },
          { returnDocument: 'after', ...(session ? { session } : {}) }
        );
        if (!slot) {
          throw new ApiError(409, 'Insufficient free capacity to confirm this booking.');
        }
        deductedHere = true;
      }

      try {
        const confirmed = await BookingModel.findOneAndUpdate(
          { _id: booking._id, status: 'Requested' },
          { $set: { status: 'Confirmed', capacity_deducted: true } },
          { returnDocument: 'after', ...(session ? { session } : {}) }
        );
        if (!confirmed) {
          throw new ApiError(409, 'Booking was concurrently confirmed or modified.');
        }
        return confirmed;
      } catch (err) {
        if (!session && deductedHere) {
          const slotLookup = booking.availability
            ? { _id: booking.availability }
            : { availability_id: booking.availability_id };
          await AvailabilityModel.findOneAndUpdate(
            slotLookup,
            { $inc: { free_capacity_tonnes: Number(booking.quantity_tonnes) } }
          );
        }
        throw err;
      }
    });

    res.status(200).json({ ok: true, status: result.status, booking: toPlain(result) });
  }

  async function releaseRequestedBooking({
    booking,
    targetStatus,
    extraFilter = {},
    conflictMessage,
    session
  }) {
    // Atomic conditional transition guarantees capacity and truck are never restored twice
    const updatedBooking = await BookingModel.findOneAndUpdate(
      { _id: booking._id, status: 'Requested', ...extraFilter },
      {
        $set: {
          status: targetStatus,
          capacity_deducted: false,
          truck_reserved: false
        }
      },
      { returnDocument: 'after', ...(session ? { session } : {}) }
    );
    if (!updatedBooking) {
      throw new ApiError(409, conflictMessage);
    }

    let restoredCapacity = false;
    try {
      if (booking.capacity_deducted) {
        const slotLookup = booking.availability
          ? { _id: booking.availability }
          : { availability_id: booking.availability_id };
        await AvailabilityModel.findOneAndUpdate(
          slotLookup,
          { $inc: { free_capacity_tonnes: Number(booking.quantity_tonnes) } },
          { returnDocument: 'after', ...(session ? { session } : {}) }
        );
        restoredCapacity = true;
      }

      if (booking.truck_reserved && (booking.truck || booking.truck_id)) {
        await releaseTruckReservation({
          truckObjectId: booking.truck,
          truckId: booking.truck_id,
          bookingId: booking.booking_id,
          TruckModel,
          session
        });
      }
    } catch (err) {
      if (!session) {
        await BookingModel.findOneAndUpdate(
          { _id: booking._id },
          {
            $set: {
              status: 'Requested',
              capacity_deducted: Boolean(booking.capacity_deducted),
              truck_reserved: Boolean(booking.truck_reserved)
            }
          }
        );
        if (restoredCapacity) {
          const slotLookup = booking.availability
            ? { _id: booking.availability }
            : { availability_id: booking.availability_id };
          await AvailabilityModel.findOneAndUpdate(
            slotLookup,
            { $inc: { free_capacity_tonnes: -Number(booking.quantity_tonnes) } }
          );
        }
      }
      throw err;
    }

    return updatedBooking;
  }

  async function declineBooking(req, res) {
    const lookup = buildBookingLookup(req.params.id);

    const result = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const booking = await BookingModel.findOne(lookup, null, opts);
      if (!booking) {
        throw new ApiError(404, 'Booking not found.');
      }

      const facility = await resolveBookingFacility(booking, opts);
      if (!facility || facility.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only manage bookings for your own facilities.');
      }

      if (booking.status !== 'Requested') {
        throw new ApiError(409, `Cannot decline a booking in '${booking.status}' state.`);
      }

      return releaseRequestedBooking({
        booking,
        targetStatus: 'Declined',
        conflictMessage: 'Booking was concurrently updated or already declined.',
        session
      });
    });

    res.status(200).json({ ok: true, status: result.status, booking: toPlain(result) });
  }

  async function cancelBooking(req, res) {
    const lookup = buildBookingLookup(req.params.id);

    const result = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const booking = await BookingModel.findOne(lookup, null, opts);
      if (!booking) {
        throw new ApiError(404, 'Booking not found.');
      }

      if (booking.user_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only cancel your own bookings.');
      }

      if (booking.status !== 'Requested') {
        throw new ApiError(409, `Cannot cancel a booking in '${booking.status}' state.`);
      }

      return releaseRequestedBooking({
        booking,
        targetStatus: 'Cancelled',
        extraFilter: { user_id: req.user.user_id },
        conflictMessage: 'Booking was concurrently updated or already cancelled.',
        session
      });
    });

    res.status(200).json({ ok: true, status: result.status, booking: toPlain(result) });
  }

  async function completeBooking(req, res) {
    const lookup = buildBookingLookup(req.params.id);

    const outcome = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const booking = await BookingModel.findOne(lookup, null, opts);
      if (!booking) {
        throw new ApiError(404, 'Booking not found.');
      }

      const facility = await resolveBookingFacility(booking, opts);
      if (!facility || facility.owner_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only manage bookings for your own facilities.');
      }

      if (booking.status !== 'Confirmed') {
        throw new ApiError(409, 'Only Confirmed bookings can be marked Completed.');
      }

      // Check existing payment first so duplicate billing is prevented
      const existingPayment = await PaymentModel.findOne(
        { $or: [{ booking: booking._id }, { booking_id: booking.booking_id }] },
        null,
        opts
      );

      const completed = await BookingModel.findOneAndUpdate(
        { _id: booking._id, status: 'Confirmed' },
        { $set: { status: 'Completed', truck_reserved: false } },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      if (!completed) {
        throw new ApiError(409, 'Booking was concurrently completed or modified.');
      }

      let createdPayment = null;
      try {
        if (booking.truck_reserved && (booking.truck || booking.truck_id)) {
          await releaseTruckReservation({
            truckObjectId: booking.truck,
            truckId: booking.truck_id,
            bookingId: booking.booking_id,
            TruckModel,
            session
          });
        }

        if (!existingPayment) {
          const days = daysBetween(booking.start_date, booking.end_date);
          // Strictly use historical price snapshot from booking creation
          const rate = Number(booking.price_per_tonne ?? facility.price_per_tonne ?? 0);
          const amount = Math.round(Number(booking.quantity_tonnes) * days * rate * 100) / 100;

          const payPayload = {
            payment_id: generateId('PAY'),
            booking: booking._id,
            booking_id: booking.booking_id,
            farmer: booking.farmer,
            user_id: booking.user_id,
            facility: booking.facility || facility._id || null,
            facility_name: booking.facility_name || facility.name || 'Cold Storage',
            bill_date: new Date().toISOString().slice(0, 10),
            amount,
            payment_method: '',
            payment_status: 'Pending',
            payment_date: null
          };

          try {
            if (session) {
              const docs = await PaymentModel.create([payPayload], { session });
              createdPayment = docs[0];
            } else {
              createdPayment = await PaymentModel.create(payPayload);
            }
          } catch (err) {
            if (err?.code === 11000) {
              throw new ApiError(409, `Bill already exists for booking ${booking.booking_id}.`);
            }
            throw err;
          }
        }
      } catch (err) {
        if (!session) {
          await BookingModel.findOneAndUpdate(
            { _id: booking._id },
            { $set: { status: 'Confirmed', truck_reserved: Boolean(booking.truck_reserved) } }
          );
        }
        throw err;
      }

      return { booking: completed, payment: createdPayment || existingPayment };
    });

    res.status(200).json({
      ok: true,
      status: outcome.booking.status,
      booking: toPlain(outcome.booking),
      payment_id: outcome.payment?.payment_id || null,
      amount: outcome.payment?.amount ?? null
    });
  }

  return {
    createBooking,
    listMyBookings,
    listOwnerBookings,
    getOwnerDashboard,
    getBookingById,
    cancelBooking,
    confirmBooking,
    declineBooking,
    completeBooking
  };
}
