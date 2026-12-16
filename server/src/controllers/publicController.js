import { Facility } from '../models/Facility.js';
import { Availability } from '../models/Availability.js';
import { Truck } from '../models/Truck.js';
import { User } from '../models/User.js';
import {
  sanitizePublicAvailability,
  sanitizePublicFacility,
  sanitizePublicTruck
} from '../utils/publicSanitizers.js';

export function createPublicController({
  FacilityModel = Facility,
  AvailabilityModel = Availability,
  TruckModel = Truck,
  UserModel = User
} = {}) {
  async function getOverview(_req, res) {
    const [rawFacilities, rawAvailability, rawTrucks, transporters] = await Promise.all([
      FacilityModel.find({}),
      AvailabilityModel.find({}),
      TruckModel.find({}),
      UserModel.find({ role: 'Transporter' })
    ]);

    const transporterNameMap = new Map(transporters.map((u) => [u.user_id, u.name]));

    const activeAvailability = rawAvailability
      .filter((s) => Number(s.free_capacity_tonnes || 0) > 0)
      .map(sanitizePublicAvailability);

    const freeByFacility = new Map();
    for (const s of activeAvailability) {
      freeByFacility.set(
        s.facility_id,
        (freeByFacility.get(s.facility_id) || 0) + Number(s.free_capacity_tonnes || 0)
      );
    }

    const facilities = rawFacilities.map((f) => {
      const clean = sanitizePublicFacility(f);
      return {
        ...clean,
        free_capacity_tonnes: freeByFacility.get(clean.facility_id) || 0
      };
    });

    const trucks = rawTrucks.map((t) =>
      sanitizePublicTruck(t, transporterNameMap.get(t.transporter_id) || 'Verified Transporter')
    );

    const availableFacilitiesCount = facilities.filter((f) => f.free_capacity_tonnes > 0).length;
    const totalFreeCapacityTonnes = activeAvailability.reduce(
      (sum, s) => sum + Number(s.free_capacity_tonnes || 0),
      0
    );
    const activeTrucksCount = trucks.filter((t) => t.is_available === true).length;

    res.status(200).json({
      stats: {
        facilities_count: facilities.length,
        available_facilities_count: availableFacilitiesCount,
        total_free_capacity_tonnes: totalFreeCapacityTonnes,
        active_trucks_count: activeTrucksCount
      },
      facilities,
      availability: activeAvailability,
      trucks
    });
  }

  return { getOverview };
}
