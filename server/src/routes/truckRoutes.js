import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createTruckController } from '../controllers/truckController.js';

export function createTruckRouter({
  UserModel,
  tokenStore,
  jwtSecret,
  TruckModel,
  BookingModel,
  runTx
} = {}) {
  const router = Router();
  const { requireAuth, optionalAuth, requireRole } = createAuthMiddleware({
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

  router.get('/', optionalAuth, asyncHandler(controller.listTrucks));
  router.get('/:id', requireAuth, asyncHandler(controller.getTruck));
  router.post('/', requireAuth, requireRole('Transporter'), asyncHandler(controller.createTruck));
  router.put('/:id', requireAuth, requireRole('Transporter'), asyncHandler(controller.updateTruck));
  router.patch('/:id/availability', requireAuth, requireRole('Transporter'), asyncHandler(controller.toggleAvailability));
  router.delete('/:id', requireAuth, requireRole('Transporter'), asyncHandler(controller.deleteTruck));

  return router;
}
