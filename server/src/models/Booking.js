import mongoose from 'mongoose';

export const BOOKING_STATUSES = ['Requested', 'Confirmed', 'Declined', 'Completed', 'Cancelled'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const truckSnapshotSchema = new mongoose.Schema(
  {
    truck_id: { type: String, trim: true },
    route_from: { type: String, trim: true },
    route_to: { type: String, trim: true },
    capacity_tonnes: { type: Number, min: 0 }
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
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
    // Nullable ObjectId refs so historical bookings remain intact if slot/facility is later deleted
    availability: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Availability',
      default: null
    },
    availability_id: {
      type: String,
      required: [true, 'availability_id is required'],
      trim: true
    },
    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Facility',
      default: null
    },
    facility_id: {
      type: String,
      default: null,
      trim: true
    },
    truck: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Truck',
      default: null
    },
    truck_id: {
      type: String,
      default: null,
      trim: true
    },
    crop: {
      type: String,
      required: [true, 'crop is required'],
      trim: true
    },
    quantity_tonnes: {
      type: Number,
      required: [true, 'quantity_tonnes is required'],
      validate: {
        validator: (v) => Number.isFinite(v) && v > 0,
        message: 'quantity_tonnes must be greater than 0'
      }
    },
    start_date: {
      type: String,
      required: [true, 'start_date is required'],
      match: [ISO_DATE_RE, 'start_date must be in YYYY-MM-DD format']
    },
    end_date: {
      type: String,
      required: [true, 'end_date is required'],
      match: [ISO_DATE_RE, 'end_date must be in YYYY-MM-DD format'],
      validate: {
        validator(v) {
          return !this.start_date || v >= this.start_date;
        },
        message: 'end_date must be on or after start_date'
      }
    },
    status: {
      type: String,
      required: true,
      enum: {
        values: BOOKING_STATUSES,
        message: 'status must be Requested, Confirmed, Declined, Completed, or Cancelled'
      },
      default: 'Requested'
    },
    // Concurrency & reservation state flags
    capacity_deducted: {
      type: Boolean,
      default: false
    },
    truck_reserved: {
      type: Boolean,
      default: false
    },
    // Historical snapshots preserved across facility/slot/truck edits or deletions
    facility_name: {
      type: String,
      default: null,
      trim: true
    },
    facility_location: {
      type: String,
      default: null,
      trim: true
    },
    price_per_tonne: {
      type: Number,
      default: null,
      validate: {
        validator: (v) => v === null || v === undefined || (Number.isFinite(v) && v >= 0),
        message: 'price_per_tonne cannot be negative'
      }
    },
    truck_snapshot: {
      type: truckSnapshotSchema,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'bookings',
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      }
    }
  }
);

bookingSchema.index({ booking_id: 1 }, { unique: true });
bookingSchema.index({ farmer: 1, createdAt: -1 });
bookingSchema.index({ user_id: 1, createdAt: -1 });
bookingSchema.index({ availability: 1, status: 1 });
bookingSchema.index({ availability_id: 1, status: 1 });
bookingSchema.index({ facility: 1, status: 1 });
// Prevent two active (Requested or Confirmed) bookings from reserving the same truck concurrently
bookingSchema.index(
  { truck: 1 },
  {
    unique: true,
    partialFilterExpression: {
      truck: { $type: 'objectId' },
      status: { $in: ['Requested', 'Confirmed'] }
    }
  }
);

export const Booking = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
