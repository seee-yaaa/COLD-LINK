import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createFacilityController } from '../controllers/facilityController.js';
import { createAvailabilityController } from '../controllers/availabilityController.js';

export function createFacilityRouter({
  UserModel,
  tokenStore,
  jwtSecret,
  FacilityModel,
  AvailabilityModel,
  BookingModel,
  runTx
} = {}) {
  const router = Router();
  const { requireAuth, optionalAuth, requireRole } = createAuthMiddleware({
    UserModel,
    tokenStore,
    jwtSecret
  });

  const controller = createFacilityController({
    FacilityModel,
    AvailabilityModel,
    BookingModel,
    runTx
  });
  const availabilityController = createAvailabilityController({
    FacilityModel,
    AvailabilityModel,
    BookingModel,
    runTx
  });

  router.get('/', optionalAuth, asyncHandler(controller.listFacilities));
  router.get('/:id/availability', optionalAuth, asyncHandler(availabilityController.listAvailability));
  router.get('/:id', optionalAuth, asyncHandler(controller.getFacility));
  router.post('/', requireAuth, requireRole('Owner'), asyncHandler(controller.createFacility));
  router.put('/:id', requireAuth, requireRole('Owner'), asyncHandler(controller.updateFacility));
  router.delete('/:id', requireAuth, requireRole('Owner'), asyncHandler(controller.deleteFacility));

  return router;
}
