import mongoose from 'mongoose';

export const PAYMENT_METHODS = ['', 'UPI', 'Card', 'Cash'];
export const PILOT_REPORT_METHODS = ['Cash', 'UPI'];
export const PAYMENT_STATUSES = ['Pending', 'Reported', 'Paid', 'Rejected'];
export const VERIFICATION_RESULTS = ['', 'Approved', 'Rejected'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const settlementEventSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: true,
      enum: ['Reported', 'Approved', 'Rejected']
    },
    actor_id: { type: String, required: true, trim: true, uppercase: true },
    actor_role: { type: String, required: true, enum: ['Farmer', 'Owner'] },
    amount: { type: Number, min: 0 },
    payment_method: { type: String, trim: true, default: '' },
    payment_reference: { type: String, trim: true, default: '' },
    reason: { type: String, trim: true, default: '' },
    timestamp: { type: Date, default: () => new Date() }
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    payment_id: {
      type: String,
      required: [true, 'payment_id is required'],
      trim: true
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: [true, 'booking ObjectId reference is required']
    },
    booking_id: {
      type: String,
      required: [true, 'booking_id is required'],
      trim: true
    },
    farmer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'farmer ObjectId reference is required']
    },
    user_id: {
      type: String,
      required: [true, 'user_id is required'],
      trim: true,
      uppercase: true
    },
    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Facility',
      default: null
    },
    // Historical snapshot preserved even if facility is later deleted
    facility_name: {
      type: String,
      default: null,
      trim: true
    },
    bill_date: {
      type: String,
      required: [true, 'bill_date is required'],
      match: [ISO_DATE_RE, 'bill_date must be in YYYY-MM-DD format']
    },
    amount: {
      type: Number,
      required: [true, 'amount is required'],
      validate: {
        validator: (v) => Number.isFinite(v) && v >= 0,
        message: 'amount cannot be negative'
      }
    },
    payment_method: {
      type: String,
      enum: {
        values: PAYMENT_METHODS,
        message: 'payment_method must be empty, UPI, Card, or Cash'
      },
      default: ''
    },
    payment_status: {
      type: String,
      required: true,
      enum: {
        values: PAYMENT_STATUSES,
        message: 'payment_status must be Pending, Reported, Paid, or Rejected'
      },
      default: 'Pending'
    },
    payment_date: {
      type: String,
      default: null,
      validate: {
        validator: (v) => v === null || v === undefined || ISO_DATE_RE.test(v),
        message: 'payment_date must be null or in YYYY-MM-DD format'
      }
    },
    // Cash/UPI pilot reporting & owner verification audit fields
    reported_amount: {
      type: Number,
      default: null,
      validate: {
        validator: (v) => v === null || v === undefined || (Number.isFinite(v) && v >= 0),
        message: 'reported_amount cannot be negative'
      }
    },
    payment_reference: {
      type: String,
      trim: true,
      maxlength: [120, 'payment_reference cannot exceed 120 characters'],
      default: ''
    },
    reported_by: {
      type: String,
      trim: true,
      uppercase: true,
      default: null
    },
    reported_at: {
      type: Date,
      default: null
    },
    verified_by: {
      type: String,
      trim: true,
      uppercase: true,
      default: null
    },
    verified_at: {
      type: Date,
      default: null
    },
    verification_result: {
      type: String,
      enum: {
        values: VERIFICATION_RESULTS,
        message: 'verification_result must be empty, Approved, or Rejected'
      },
      default: ''
    },
    rejection_reason: {
      type: String,
      trim: true,
      maxlength: [300, 'rejection_reason cannot exceed 300 characters'],
      default: ''
    },
    settlement_history: {
      type: [settlementEventSchema],
      default: () => []
    }
  },
  {
    timestamps: true,
    collection: 'payments',
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      }
    }
  }
);

paymentSchema.index({ payment_id: 1 }, { unique: true });
paymentSchema.index({ booking: 1 }, { unique: true });
paymentSchema.index({ booking_id: 1 }, { unique: true });
paymentSchema.index({ farmer: 1, payment_status: 1 });
paymentSchema.index({ user_id: 1, payment_status: 1 });
paymentSchema.index({ facility: 1, payment_status: 1 });

export const Payment = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
