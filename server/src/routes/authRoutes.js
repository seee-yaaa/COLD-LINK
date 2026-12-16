import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createAuthRateLimiter } from '../middleware/rateLimit.js';
import { createAuthController } from '../controllers/authController.js';

export function createAuthRouter({
  UserModel,
  tokenStore,
  getOtpSecret,
  jwtOptions,
  loginRateLimiter,
  registerRateLimiter
} = {}) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({
    UserModel,
    tokenStore,
    jwtSecret: jwtOptions?.secret
  });
  const controller = createAuthController({
    UserModel,
    tokenStore,
    getOtpSecret,
    jwtOptions
  });

  const loginLimiter = loginRateLimiter || createAuthRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many login attempts. Please try again later.'
  });
  const regLimiter = registerRateLimiter || createAuthRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many registration attempts. Please try again later.'
  });

  router.post('/register', regLimiter, asyncHandler(controller.register));
  router.post('/login', loginLimiter, asyncHandler(controller.login));
  router.get('/me', requireAuth, asyncHandler(controller.me));
  router.post('/logout', requireAuth, asyncHandler(controller.logout));

  return router;
}
