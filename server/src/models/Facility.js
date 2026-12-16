import mongoose from 'mongoose';

export const DEFAULT_SUPPORTED_CROPS = ['Onion', 'Mango', 'Tomato', 'Potato', 'Grapes'];

const facilitySchema = new mongoose.Schema(
  {
    facility_id: {
      type: String,
      required: [true, 'facility_id is required'],
      trim: true
    },
    name: {
      type: String,
      required: [true, 'name is required'],
      trim: true
    },
    location: {
      type: String,
      required: [true, 'location is required'],
      trim: true
    },
    latitude: {
      type: String,
      required: [true, 'latitude is required'],
      trim: true,
      default: '15.3647'
    },
    longitude: {
      type: String,
      required: [true, 'longitude is required'],
      trim: true,
      default: '75.1240'
    },
    capacity_tonnes: {
      type: Number,
      required: [true, 'capacity_tonnes is required'],
      validate: {
        validator: (v) => Number.isFinite(v) && v > 0,
        message: 'capacity_tonnes must be greater than 0'
      }
    },
    temperature_range: {
      type: String,
      required: [true, 'temperature_range is required'],
      trim: true
    },
    price_per_tonne: {
      type: Number,
      required: [true, 'price_per_tonne is required'],
      validate: {
        validator: (v) => Number.isFinite(v) && v > 0,
        message: 'price_per_tonne must be greater than 0'
      }
    },
    supported_crops: {
      type: [String],
      default: () => [...DEFAULT_SUPPORTED_CROPS],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0 && arr.every((c) => typeof c === 'string' && c.trim().length > 0),
        message: 'supported_crops must contain at least one valid crop'
      }
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'owner ObjectId reference is required']
    },
    owner_id: {
      type: String,
      required: [true, 'owner_id is required'],
      trim: true,
      uppercase: true
    }
  },
  {
    timestamps: true,
    collection: 'facilities',
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      }
    }
  }
);

facilitySchema.index({ facility_id: 1 }, { unique: true });
facilitySchema.index({ owner: 1 });
facilitySchema.index({ owner_id: 1 });
facilitySchema.index({ location: 1, price_per_tonne: 1 });
facilitySchema.index({ supported_crops: 1 });

export const Facility = mongoose.models.Facility || mongoose.model('Facility', facilitySchema);
