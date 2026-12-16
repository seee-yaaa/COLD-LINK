import { Payment, PAYMENT_METHODS } from '../models/Payment.js';
import { Booking } from '../models/Booking.js';
import { Facility } from '../models/Facility.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { daysBetween, isValidObjectId } from '../utils/validators.js';

const ALLOWED_PAY_METHODS = PAYMENT_METHODS.filter(Boolean); // ['UPI', 'Card', 'Cash']

function buildPaymentLookup(idParam) {
  const raw = String(idParam || '').trim();
  if (!raw) {
    throw new ApiError(400, 'Payment ID is required.');
  }
  if (isValidObjectId(raw)) {
    return { $or: [{ _id: raw }, { payment_id: raw }] };
  }
  return { payment_id: raw };
}

function toPlain(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete plain.__v;
  return plain;
}

export function createPaymentController({
  PaymentModel = Payment,
  BookingModel = Booking,
  FacilityModel = Facility,
  UserModel = User,
  runTx = runInTransaction
} = {}) {
  async function enrichPayments(payments, { includeFarmerName = false } = {}) {
    if (!payments.length) return [];
    const bookingIds = [...new Set(payments.map((p) => p.booking_id).filter(Boolean))];
    const bookings = bookingIds.length
      ? await BookingModel.find({ booking_id: { $in: bookingIds } })
      : [];
    const bookingMap = new Map(bookings.map((b) => [b.booking_id, b]));

    let userMap = new Map();
    if (includeFarmerName) {
      const userIds = [...new Set(payments.map((p) => p.user_id).filter(Boolean))];
      const users = userIds.length ? await UserModel.find({ user_id: { $in: userIds } }) : [];
      userMap = new Map(users.map((u) => [u.user_id, u.name]));
    }

    return payments.map((p) => {
      const plain = toPlain(p);
      const b = bookingMap.get(plain.booking_id);
      const qty = b ? Number(b.quantity_tonnes || 0) : 0;
      const days = b ? daysBetween(b.start_date, b.end_date) : 1;
      const rate = b ? Number(b.price_per_tonne ?? 0) : 0;
      const facilityName = plain.facility_name || b?.facility_name || 'Cold Storage';

      const enriched = {
        ...plain,
        facility_name: facilityName,
        crop: b?.crop || null,
        start_date: b?.start_date || null,
        end_date: b?.end_date || null,
        qty,
        days,
        rate,
        amount: plain.amount ?? Math.round(qty * days * rate * 100) / 100
      };
      if (includeFarmerName) {
        enriched.farmer_name = userMap.get(plain.user_id) || plain.user_id;
      }
      return enriched;
    });
  }

  async function resolveOwnerFacilityScope(ownerUserId, opts) {
    const facilities = await FacilityModel.find({ owner_id: ownerUserId }, null, opts);
    const facOids = new Set(facilities.map((f) => String(f._id)));
    const facIds = new Set(facilities.map((f) => f.facility_id));
    return { facilities, facOids, facIds };
  }

  async function isPaymentOwnedByOwner(payment, ownerUserId, opts) {
    const { facOids, facIds } = await resolveOwnerFacilityScope(ownerUserId, opts);
    if (payment.facility && facOids.has(String(payment.facility))) {
      return true;
    }
    const booking = payment.booking
      ? await BookingModel.findOne({ _id: payment.booking }, null, opts)
      : await BookingModel.findOne({ booking_id: payment.booking_id }, null, opts);
    if (!booking) return false;
    if (booking.facility && facOids.has(String(booking.facility))) return true;
    if (booking.facility_id && facIds.has(booking.facility_id)) return true;
    return false;
  }

  async function listMyPayments(req, res) {
    const raw = await PaymentModel.find({ user_id: req.user.user_id });
    const sorted = [...raw].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const bills = await enrichPayments(sorted);
    res.status(200).json({ bills });
  }

  async function listOwnerPayments(req, res) {
    const { facOids, facIds } = await resolveOwnerFacilityScope(req.user.user_id);
    if (!facOids.size) {
      return res.status(200).json({ bills: [] });
    }

    const ownerBookings = await BookingModel.find({
      $or: [
        { facility: { $in: [...facOids] } },
        { facility_id: { $in: [...facIds] } }
      ]
    });
    const bookingIds = ownerBookings.map((b) => b.booking_id);

    const raw = await PaymentModel.find({
      $or: [
        { facility: { $in: [...facOids] } },
        ...(bookingIds.length ? [{ booking_id: { $in: bookingIds } }] : [])
      ]
    });

    const sorted = [...raw].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const bills = await enrichPayments(sorted, { includeFarmerName: true });
    return res.status(200).json({ bills });
  }

  async function getPaymentById(req, res) {
    const payment = await PaymentModel.findOne(buildPaymentLookup(req.params.id));
    if (!payment) {
      throw new ApiError(404, 'Payment bill not found.');
    }

    if (req.user.role === 'Farmer') {
      if (payment.user_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only view your own payment records.');
      }
      const [bill] = await enrichPayments([payment]);
      return res.status(200).json({ payment: bill });
    }

    if (req.user.role === 'Owner') {
      const allowed = await isPaymentOwnedByOwner(payment, req.user.user_id);
      if (!allowed) {
        throw new ApiError(403, 'You can only view payments for your own facilities.');
      }
      const [bill] = await enrichPayments([payment], { includeFarmerName: true });
      return res.status(200).json({ payment: bill });
    }

    throw new ApiError(403, 'You do not have permission to view payment records.');
  }

  async function payBill(req, res) {
    const lookup = buildPaymentLookup(req.params.id);
    const body = req.body || {};

    const payment_method = String(body.payment_method || '').trim();
    if (!ALLOWED_PAY_METHODS.includes(payment_method)) {
      throw new ApiError(400, `Unsupported payment method. Allowed methods: ${ALLOWED_PAY_METHODS.join(', ')}.`);
    }

    if (body.amount === undefined || body.amount === null || body.amount === '') {
      throw new ApiError(400, 'Payment amount is required.');
    }
    const suppliedAmount = Number(body.amount);
    if (!Number.isFinite(suppliedAmount) || suppliedAmount < 0) {
      throw new ApiError(400, 'Payment amount must be a valid non-negative number.');
    }

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const payment = await PaymentModel.findOne(lookup, null, opts);
      if (!payment) {
        throw new ApiError(404, 'Payment bill not found.');
      }

      if (payment.user_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only pay your own bills.');
      }

      if (payment.payment_status !== 'Pending') {
        throw new ApiError(409, 'This bill has already been paid.');
      }

      const booking = payment.booking
        ? await BookingModel.findOne({ _id: payment.booking }, null, opts)
        : await BookingModel.findOne({ booking_id: payment.booking_id }, null, opts);
      if (!booking) {
        throw new ApiError(404, 'Associated booking record not found.');
      }
      if (booking.status !== 'Completed') {
        throw new ApiError(409, 'Payment can only be recorded after the booking is Completed.');
      }

      const expectedDays = daysBetween(booking.start_date, booking.end_date);
      const expectedRate = Number(booking.price_per_tonne ?? 0);
      const expectedHistoricalAmount = Math.round(Number(booking.quantity_tonnes) * expectedDays * expectedRate * 100) / 100;
      const billAmount = Number(payment.amount);

      if (Math.abs(billAmount - expectedHistoricalAmount) >= 0.01) {
        throw new ApiError(409, 'Bill amount does not match historical booking calculation.');
      }

      if (Math.abs(suppliedAmount - billAmount) >= 0.01) {
        throw new ApiError(400, `Payment amount (${suppliedAmount}) must exactly match the generated bill (${billAmount}).`);
      }

      const today = new Date().toISOString().slice(0, 10);
      const saved = await PaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          user_id: req.user.user_id,
          payment_status: 'Pending',
          amount: billAmount
        },
        {
          $set: {
            payment_method,
            payment_status: 'Paid',
            payment_date: today
          }
        },
        { new: true, runValidators: true, ...(session ? { session } : {}) }
      );

      if (!saved) {
        throw new ApiError(409, 'This bill has already been paid or was concurrently updated.');
      }
      return saved;
    });

    const [enriched] = await enrichPayments([updated]);
    res.status(200).json({ payment: enriched });
  }

  return {
    listMyPayments,
    listOwnerPayments,
    getPaymentById,
    payBill
  };
}
