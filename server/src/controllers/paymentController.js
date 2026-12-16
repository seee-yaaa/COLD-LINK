import { Payment, PILOT_REPORT_METHODS, PAYMENT_STATUSES } from '../models/Payment.js';
import { Booking } from '../models/Booking.js';
import { Facility } from '../models/Facility.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { daysBetween, isValidObjectId } from '../utils/validators.js';

const ALLOWED_REPORT_METHODS = [...PILOT_REPORT_METHODS]; // ['Cash', 'UPI']
const SENSITIVE_REF_RE = /\b(pin|cvv|cvc|password|passcode|otp|mpin)\b/i;
const CARD_DIGITS_RE = /(?:\d[\s-]?){13,19}/;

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
    const requestedStatus = String(req.query?.status || '').trim();
    if (requestedStatus && !PAYMENT_STATUSES.includes(requestedStatus)) {
      throw new ApiError(400, `Invalid payment status filter. Allowed: ${PAYMENT_STATUSES.join(', ')}.`);
    }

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

    const scopeQuery = {
      $or: [
        { facility: { $in: [...facOids] } },
        ...(bookingIds.length ? [{ booking_id: { $in: bookingIds } }] : [])
      ]
    };
    const raw = await PaymentModel.find(
      requestedStatus ? { ...scopeQuery, payment_status: requestedStatus } : scopeQuery
    );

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

  async function validateBillAgainstBooking(payment, opts) {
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

    return { booking, billAmount };
  }

  async function reportPayment(req, res) {
    const lookup = buildPaymentLookup(req.params.id);
    const body = req.body || {};

    const payment_method = String(body.payment_method || '').trim();
    if (!ALLOWED_REPORT_METHODS.includes(payment_method)) {
      throw new ApiError(
        400,
        `Unsupported pilot settlement method. Allowed methods: ${ALLOWED_REPORT_METHODS.join(', ')}.`
      );
    }

    if (body.amount === undefined || body.amount === null || body.amount === '') {
      throw new ApiError(400, 'Payment amount is required.');
    }
    const suppliedAmount = Number(body.amount);
    if (!Number.isFinite(suppliedAmount) || suppliedAmount < 0) {
      throw new ApiError(400, 'Payment amount must be a valid non-negative number.');
    }

    const payment_reference = String(body.payment_reference ?? body.reference ?? body.note ?? '').trim();
    if (payment_reference.length > 120) {
      throw new ApiError(400, 'Payment reference cannot exceed 120 characters.');
    }
    if (SENSITIVE_REF_RE.test(payment_reference) || CARD_DIGITS_RE.test(payment_reference)) {
      throw new ApiError(400, 'Do not enter UPI PINs, card numbers, CVV, or bank passwords.');
    }

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const payment = await PaymentModel.findOne(lookup, null, opts);
      if (!payment) {
        throw new ApiError(404, 'Payment bill not found.');
      }

      if (payment.user_id !== req.user.user_id) {
        throw new ApiError(403, 'You can only report payments for your own bills.');
      }

      if (payment.payment_status === 'Paid') {
        throw new ApiError(409, 'This bill has already been verified and marked Paid.');
      }
      if (payment.payment_status === 'Reported') {
        throw new ApiError(409, 'A payment report is already pending owner verification.');
      }
      if (!['Pending', 'Rejected'].includes(payment.payment_status)) {
        throw new ApiError(409, `Cannot submit a payment report from status ${payment.payment_status}.`);
      }

      const { billAmount } = await validateBillAgainstBooking(payment, opts);
      if (Math.abs(suppliedAmount - billAmount) >= 0.01) {
        throw new ApiError(400, `Payment amount (${suppliedAmount}) must exactly match the generated bill (${billAmount}).`);
      }

      const now = new Date();
      const prevHistory = Array.isArray(payment.settlement_history) ? payment.settlement_history : [];
      const nextHistory = [
        ...prevHistory,
        {
          action: 'Reported',
          actor_id: req.user.user_id,
          actor_role: 'Farmer',
          amount: suppliedAmount,
          payment_method,
          payment_reference,
          reason: '',
          timestamp: now
        }
      ];

      const saved = await PaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          user_id: req.user.user_id,
          payment_status: { $in: ['Pending', 'Rejected'] },
          amount: billAmount
        },
        {
          $set: {
            payment_method,
            payment_status: 'Reported',
            reported_amount: suppliedAmount,
            payment_reference,
            reported_by: req.user.user_id,
            reported_at: now,
            verification_result: '',
            rejection_reason: '',
            settlement_history: nextHistory
          }
        },
        { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
      );

      if (!saved) {
        throw new ApiError(409, 'Payment report could not be submitted because the bill was concurrently updated.');
      }
      return saved;
    });

    const [enriched] = await enrichPayments([updated]);
    res.status(200).json({ payment: enriched });
  }

  async function verifyPayment(req, res) {
    const lookup = buildPaymentLookup(req.params.id);

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const payment = await PaymentModel.findOne(lookup, null, opts);
      if (!payment) {
        throw new ApiError(404, 'Payment bill not found.');
      }

      const allowed = await isPaymentOwnedByOwner(payment, req.user.user_id, opts);
      if (!allowed) {
        throw new ApiError(403, 'You can only verify payments for your own facilities.');
      }

      if (payment.payment_status === 'Paid') {
        throw new ApiError(409, 'This payment has already been verified as Paid.');
      }
      if (payment.payment_status !== 'Reported') {
        throw new ApiError(409, 'Only Reported payments can be verified by the storage owner.');
      }

      const { billAmount } = await validateBillAgainstBooking(payment, opts);
      const reportedAmount = Number(payment.reported_amount);
      if (!Number.isFinite(reportedAmount) || Math.abs(reportedAmount - billAmount) >= 0.01) {
        throw new ApiError(409, 'Reported payment amount does not match the generated bill amount.');
      }

      const today = new Date().toISOString().slice(0, 10);
      const now = new Date();
      const prevHistory = Array.isArray(payment.settlement_history) ? payment.settlement_history : [];
      const nextHistory = [
        ...prevHistory,
        {
          action: 'Approved',
          actor_id: req.user.user_id,
          actor_role: 'Owner',
          amount: reportedAmount,
          payment_method: payment.payment_method || '',
          payment_reference: payment.payment_reference || '',
          reason: '',
          timestamp: now
        }
      ];

      const saved = await PaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          payment_status: 'Reported',
          amount: billAmount
        },
        {
          $set: {
            payment_status: 'Paid',
            payment_date: today,
            verified_by: req.user.user_id,
            verified_at: now,
            verification_result: 'Approved',
            rejection_reason: '',
            settlement_history: nextHistory
          }
        },
        { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
      );

      if (!saved) {
        throw new ApiError(409, 'Payment verification conflict: this report was already processed.');
      }
      return saved;
    });

    const [enriched] = await enrichPayments([updated], { includeFarmerName: true });
    res.status(200).json({ payment: enriched });
  }

  async function rejectPayment(req, res) {
    const lookup = buildPaymentLookup(req.params.id);
    const body = req.body || {};
    const reason = String(body.reason ?? body.rejection_reason ?? '').trim();

    if (reason.length < 3) {
      throw new ApiError(400, 'Rejection reason must be at least 3 characters.');
    }
    if (reason.length > 300) {
      throw new ApiError(400, 'Rejection reason cannot exceed 300 characters.');
    }

    const updated = await runTx(async (session) => {
      const opts = session ? { session } : undefined;
      const payment = await PaymentModel.findOne(lookup, null, opts);
      if (!payment) {
        throw new ApiError(404, 'Payment bill not found.');
      }

      const allowed = await isPaymentOwnedByOwner(payment, req.user.user_id, opts);
      if (!allowed) {
        throw new ApiError(403, 'You can only reject payments for your own facilities.');
      }

      if (payment.payment_status === 'Paid') {
        throw new ApiError(409, 'This payment has already been verified as Paid.');
      }
      if (payment.payment_status !== 'Reported') {
        throw new ApiError(409, 'Only Reported payments can be rejected by the storage owner.');
      }

      const now = new Date();
      const prevHistory = Array.isArray(payment.settlement_history) ? payment.settlement_history : [];
      const nextHistory = [
        ...prevHistory,
        {
          action: 'Rejected',
          actor_id: req.user.user_id,
          actor_role: 'Owner',
          amount: payment.reported_amount ?? payment.amount,
          payment_method: payment.payment_method || '',
          payment_reference: payment.payment_reference || '',
          reason,
          timestamp: now
        }
      ];

      const saved = await PaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          payment_status: 'Reported'
        },
        {
          $set: {
            payment_status: 'Rejected',
            payment_date: null,
            verified_by: req.user.user_id,
            verified_at: now,
            verification_result: 'Rejected',
            rejection_reason: reason,
            settlement_history: nextHistory
          }
        },
        { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
      );

      if (!saved) {
        throw new ApiError(409, 'Payment rejection conflict: this report was already processed.');
      }
      return saved;
    });

    const [enriched] = await enrichPayments([updated], { includeFarmerName: true });
    res.status(200).json({ payment: enriched });
  }

  return {
    listMyPayments,
    listOwnerPayments,
    getPaymentById,
    reportPayment,
    verifyPayment,
    rejectPayment,
    payBill: reportPayment
  };
}
