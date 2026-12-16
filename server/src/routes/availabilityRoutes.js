import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createAvailabilityController } from '../controllers/availabilityController.js';

export function createAvailabilityRouter({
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

  const controller = createAvailabilityController({
    FacilityModel,
    AvailabilityModel,
    BookingModel,
    runTx
  });

  router.get('/', optionalAuth, asyncHandler(controller.listAvailability));
  router.get('/:id', optionalAuth, asyncHandler(controller.getAvailability));
  router.post('/', requireAuth, requireRole('Owner'), asyncHandler(controller.createAvailability));
  router.put('/:id', requireAuth, requireRole('Owner'), asyncHandler(controller.updateAvailability));
  router.patch('/:id', requireAuth, requireRole('Owner'), asyncHandler(controller.updateAvailability));
  router.delete('/:id', requireAuth, requireRole('Owner'), asyncHandler(controller.deleteAvailability));

  return router;
}
