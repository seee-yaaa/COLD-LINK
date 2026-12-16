import { Truck } from '../models/Truck.js';
import { Booking } from '../models/Booking.js';
import { ApiError } from '../utils/errors.js';

export async function reserveTruckForBooking({
  truckLookup,
  bookingObjectId,
  bookingId,
  requiredCapacity,
  TruckModel = Truck,
  BookingModel = Booking,
  session = null
}) {
  const opts = session ? { session } : undefined;
  const truck = await TruckModel.findOne(truckLookup, null, opts);
  if (!truck) {
    throw new ApiError(404, 'Selected truck not found.');
  }

  const activeConflict = await BookingModel.findOne(
    {
      $or: [{ truck: truck._id }, { truck_id: truck.truck_id }],
      status: { $in: ['Requested', 'Confirmed'] }
    },
    null,
    opts
  );
  if (activeConflict) {
    throw new ApiError(409, `Truck ${truck.truck_id} is already reserved by an active booking.`);
  }

  if (Number(truck.capacity_tonnes) < Number(requiredCapacity)) {
    throw new ApiError(
      400,
      `Selected truck (${truck.capacity_tonnes} MT) cannot carry ${requiredCapacity} MT.`
    );
  }

  const reserved = await TruckModel.findOneAndUpdate(
    {
      _id: truck._id,
      is_available: true,
      reserved_by_booking: null,
      reserved_booking_id: null,
      capacity_tonnes: { $gte: Number(requiredCapacity) }
    },
    {
      $set: {
        reserved_by_booking: bookingObjectId,
        reserved_booking_id: bookingId,
        is_available: false
      }
    },
    { returnDocument: 'after', ...(session ? { session } : {}) }
  );

  if (!reserved) {
    throw new ApiError(409, `Truck ${truck.truck_id} is no longer available or was concurrently reserved.`);
  }

  return reserved;
}

export async function releaseTruckReservation({
  truckObjectId,
  truckId,
  bookingId,
  TruckModel = Truck,
  session = null
}) {
  const filter = {
    ...(truckObjectId ? { _id: truckObjectId } : { truck_id: truckId }),
    reserved_booking_id: bookingId
  };
  return TruckModel.findOneAndUpdate(
    filter,
    {
      $set: {
        reserved_by_booking: null,
        reserved_booking_id: null,
        is_available: true
      }
    },
    { returnDocument: 'after', ...(session ? { session } : {}) }
  );
}
