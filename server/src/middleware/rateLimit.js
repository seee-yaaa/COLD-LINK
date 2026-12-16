import rateLimit from 'express-rate-limit';

export function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many authentication attempts. Please try again later.'
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({ error: message });
    }
  });
}
