import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createTruckController } from '../controllers/truckController.js';

export function createTransporterRouter({
  UserModel,
  tokenStore,
  jwtSecret,
  TruckModel,
  BookingModel,
  runTx
} = {}) {
  const router = Router();
  const { requireAuth, requireRole } = createAuthMiddleware({
    UserModel,
    tokenStore,
    jwtSecret
  });

  const controller = createTruckController({
    TruckModel,
    BookingModel,
    UserModel,
    runTx
  });

  router.get('/trucks', requireAuth, requireRole('Transporter'), asyncHandler(controller.listMyTrucks));

  return router;
}
