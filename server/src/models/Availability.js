import mongoose from 'mongoose';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const availabilitySchema = new mongoose.Schema(
  {
    availability_id: {
      type: String,
      required: [true, 'availability_id is required'],
      trim: true
    },
    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Facility',
      required: [true, 'facility ObjectId reference is required']
    },
    facility_id: {
      type: String,
      required: [true, 'facility_id is required'],
      trim: true
    },
    from_date: {
      type: String,
      required: [true, 'from_date is required'],
      match: [ISO_DATE_RE, 'from_date must be in YYYY-MM-DD format']
    },
    to_date: {
      type: String,
      required: [true, 'to_date is required'],
      match: [ISO_DATE_RE, 'to_date must be in YYYY-MM-DD format'],
      validate: {
        validator(v) {
          return !this.from_date || v >= this.from_date;
        },
        message: 'to_date must be on or after from_date'
      }
    },
    free_capacity_tonnes: {
      type: Number,
      required: [true, 'free_capacity_tonnes is required'],
      validate: {
        validator(v) {
          if (!Number.isFinite(v) || v < 0) return false;
          if (this.isNew && v <= 0) return false;
          return true;
        },
        message: 'free_capacity_tonnes must be non-negative (and greater than 0 when creating a new slot)'
      }
    }
  },
  {
    timestamps: true,
    collection: 'availability',
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      }
    }
  }
);

availabilitySchema.index({ availability_id: 1 }, { unique: true });
availabilitySchema.index({ facility: 1, from_date: 1, to_date: 1 });
availabilitySchema.index({ facility_id: 1 });
availabilitySchema.index({ free_capacity_tonnes: 1 });

export const Availability = mongoose.models.Availability || mongoose.model('Availability', availabilitySchema);
