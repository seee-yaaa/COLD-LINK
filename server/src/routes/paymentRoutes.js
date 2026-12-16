import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createPaymentController } from '../controllers/paymentController.js';

export function createPaymentRouter({
  UserModel,
  tokenStore,
  jwtSecret,
  PaymentModel,
  BookingModel,
  FacilityModel,
  runTx
} = {}) {
  const router = Router();
  const { requireAuth, requireRole } = createAuthMiddleware({
    UserModel,
    tokenStore,
    jwtSecret
  });

  const controller = createPaymentController({
    PaymentModel,
    BookingModel,
    FacilityModel,
    UserModel,
    runTx
  });

  router.get('/my', requireAuth, requireRole('Farmer'), asyncHandler(controller.listMyPayments));
  router.get('/owner', requireAuth, requireRole('Owner'), asyncHandler(controller.listOwnerPayments));
  router.get('/:id', requireAuth, asyncHandler(controller.getPaymentById));
  router.post('/:id/report', requireAuth, requireRole('Farmer'), asyncHandler(controller.reportPayment));
  router.post('/:id/pay', requireAuth, requireRole('Farmer'), asyncHandler(controller.reportPayment));
  router.post('/:id/verify', requireAuth, requireRole('Owner'), asyncHandler(controller.verifyPayment));
  router.post('/:id/reject', requireAuth, requireRole('Owner'), asyncHandler(controller.rejectPayment));

  return router;
}
