export function sanitizePublicFacility(doc) {
  const plain = typeof doc?.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    facility_id: plain.facility_id,
    name: plain.name,
    location: plain.location,
    latitude: plain.latitude,
    longitude: plain.longitude,
    capacity_tonnes: Number(plain.capacity_tonnes),
    temperature_range: plain.temperature_range,
    price_per_tonne: Number(plain.price_per_tonne),
    supported_crops: Array.isArray(plain.supported_crops) ? [...plain.supported_crops] : []
  };
}

export function sanitizePublicAvailability(doc) {
  const plain = typeof doc?.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    availability_id: plain.availability_id,
    facility_id: plain.facility_id,
    from_date: plain.from_date,
    to_date: plain.to_date,
    free_capacity_tonnes: Number(plain.free_capacity_tonnes)
  };
}

export function sanitizePublicTruck(doc, transporterName = 'Verified Transporter') {
  const plain = typeof doc?.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    truck_id: plain.truck_id,
    capacity_tonnes: Number(plain.capacity_tonnes),
    route_from: plain.route_from,
    route_to: plain.route_to,
    is_available: Boolean(plain.is_available && !plain.reserved_by_booking && !plain.reserved_booking_id),
    transporter_name: plain.transporter_name || transporterName
  };
}
