import mongoose from 'mongoose';

const truckSchema = new mongoose.Schema(
  {
    truck_id: {
      type: String,
      required: [true, 'truck_id is required'],
      trim: true,
      uppercase: true
    },
    transporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'transporter ObjectId reference is required']
    },
    transporter_id: {
      type: String,
      required: [true, 'transporter_id is required'],
      trim: true,
      uppercase: true
    },
    capacity_tonnes: {
      type: Number,
      required: [true, 'capacity_tonnes is required'],
      validate: {
        validator: (v) => Number.isFinite(v) && v > 0,
        message: 'capacity_tonnes must be greater than 0'
      }
    },
    route_from: {
      type: String,
      required: [true, 'route_from is required'],
      trim: true
    },
    route_to: {
      type: String,
      required: [true, 'route_to is required'],
      trim: true
    },
    contact_number: {
      type: String,
      required: [true, 'contact_number is required'],
      trim: true
    },
    is_available: {
      type: Boolean,
      required: true,
      default: true
    },
    reserved_by_booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      default: null
    },
    reserved_booking_id: {
      type: String,
      default: null,
      trim: true
    }
  },
  {
    timestamps: true,
    collection: 'trucks',
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      }
    }
  }
);

truckSchema.index({ truck_id: 1 }, { unique: true });
truckSchema.index({ transporter: 1 });
truckSchema.index({ transporter_id: 1 });
truckSchema.index({ route_from: 1, route_to: 1, is_available: 1 });
truckSchema.index({ reserved_by_booking: 1 });

export const Truck = mongoose.models.Truck || mongoose.model('Truck', truckSchema);
