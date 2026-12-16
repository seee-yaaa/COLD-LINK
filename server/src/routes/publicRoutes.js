import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createPublicController } from '../controllers/publicController.js';

export function createPublicRouter({
  FacilityModel,
  AvailabilityModel,
  TruckModel,
  UserModel
} = {}) {
  const router = Router();
  const controller = createPublicController({
    FacilityModel,
    AvailabilityModel,
    TruckModel,
    UserModel
  });

  router.get('/overview', asyncHandler(controller.getOverview));

  return router;
}
