import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createBookingController } from '../controllers/bookingController.js';

export function createBookingRouter({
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

  router.post('/', requireAuth, requireRole('Farmer'), asyncHandler(controller.createBooking));
  router.get('/my', requireAuth, requireRole('Farmer'), asyncHandler(controller.listMyBookings));
  router.get('/owner', requireAuth, requireRole('Owner'), asyncHandler(controller.listOwnerBookings));
  router.get('/:id', requireAuth, asyncHandler(controller.getBookingById));
  router.post('/:id/cancel', requireAuth, requireRole('Farmer'), asyncHandler(controller.cancelBooking));
  router.post('/:id/confirm', requireAuth, requireRole('Owner'), asyncHandler(controller.confirmBooking));
  router.post('/:id/decline', requireAuth, requireRole('Owner'), asyncHandler(controller.declineBooking));
  router.post('/:id/complete', requireAuth, requireRole('Owner'), asyncHandler(controller.completeBooking));

  return router;
}
