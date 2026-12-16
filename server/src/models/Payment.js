import mongoose from 'mongoose';

export const PAYMENT_METHODS = ['', 'UPI', 'Card', 'Cash'];
export const PAYMENT_STATUSES = ['Pending', 'Paid'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
        message: 'payment_status must be Pending or Paid'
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
