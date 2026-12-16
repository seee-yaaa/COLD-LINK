import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createBookingController } from '../controllers/bookingController.js';

export function createOwnerRouter({
  UserModel,
  tokenStore,
  jwtSecret,
  BookingModel,
  AvailabilityModel,
  FacilityModel,
  TruckModel,
  PaymentModel,
  runTx
} = {}) {
  const router = Router();
  const { requireAuth, requireRole } = createAuthMiddleware({
    UserModel,
    tokenStore,
    jwtSecret
  });

  const controller = createBookingController({
    BookingModel,
    AvailabilityModel,
    FacilityModel,
    TruckModel,
    PaymentModel,
    UserModel,
    runTx
  });

  router.get('/dashboard', requireAuth, requireRole('Owner'), asyncHandler(controller.getOwnerDashboard));

  return router;
}
