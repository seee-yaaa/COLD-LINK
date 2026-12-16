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

export function createGeneralApiRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 120,
  message = 'Too many API requests. Please try again later.',
  skip = (req) => req.path === '/health' || req.path === '/ready'
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip,
    handler(_req, res) {
      res.status(429).json({ error: message });
    }
  });
}
