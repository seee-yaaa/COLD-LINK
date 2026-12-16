import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createAuthRateLimiter } from '../middleware/rateLimit.js';
import { createAuthController } from '../controllers/authController.js';

export function createAuthRouter({
  UserModel,
  ResetTokenModel,
  tokenStore,
  emailService,
  getOtpSecret,
  getClientUrl,
  getResetTtlMinutes,
  getNodeEnv,
  getAllowDemoReset,
  getEmailProvider,
  jwtOptions,
  loginRateLimiter,
  registerRateLimiter,
  forgotPasswordRateLimiter,
  resetPasswordRateLimiter
} = {}) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({
    UserModel,
    tokenStore,
    jwtSecret: jwtOptions?.secret
  });
  const controller = createAuthController({
    UserModel,
    ResetTokenModel,
    tokenStore,
    emailService,
    getOtpSecret,
    getClientUrl,
    getResetTtlMinutes,
    getNodeEnv,
    getAllowDemoReset,
    getEmailProvider,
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
  const forgotLimiter = forgotPasswordRateLimiter || createAuthRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Too many password reset requests. Please try again later.'
  });
  const resetLimiter = resetPasswordRateLimiter || createAuthRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many password reset attempts. Please try again later.'
  });

  router.post('/register', regLimiter, asyncHandler(controller.register));
  router.post('/login', loginLimiter, asyncHandler(controller.login));
  router.get('/me', requireAuth, asyncHandler(controller.me));
  router.post('/logout', requireAuth, asyncHandler(controller.logout));
  router.patch('/email', requireAuth, asyncHandler(controller.updateEmail));
  router.post('/forgot-password', forgotLimiter, asyncHandler(controller.forgotPassword));
  router.post('/reset-password', resetLimiter, asyncHandler(controller.resetPassword));

  return router;
}
