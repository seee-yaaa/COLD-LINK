import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { getDbStatus as defaultGetDbStatus } from './config/db.js';
import { createGeneralApiRateLimiter } from './middleware/rateLimit.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createFacilityRouter } from './routes/facilityRoutes.js';
import { createAvailabilityRouter } from './routes/availabilityRoutes.js';
import { createTruckRouter } from './routes/truckRoutes.js';
import { createTransporterRouter } from './routes/transporterRoutes.js';
import { createBookingRouter } from './routes/bookingRoutes.js';
import { createOwnerRouter } from './routes/ownerRoutes.js';
import { createPaymentRouter } from './routes/paymentRoutes.js';
import { createPublicRouter } from './routes/publicRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_CLIENT_DIST_PATH = path.resolve(__dirname, '../../client/dist');
const LOCALHOST_DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function createApp({
  getDbStatus = defaultGetDbStatus,
  trustProxy = env.trustProxy,
  apiRateLimiter,
  serveClient = env.serveClient,
  clientDistPath = DEFAULT_CLIENT_DIST_PATH,
  authDeps = {},
  facilityDeps = {},
  availabilityDeps = {},
  truckDeps = {},
  bookingDeps = {},
  paymentDeps = {},
  publicDeps = {},
  registerExtraRoutes
} = {}) {
  const app = express();

  app.set('trust proxy', trustProxy);

  app.use(helmet());

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const isAllowedLocalDevOrigin =
        env.nodeEnv === 'development' && LOCALHOST_DEV_ORIGIN_RE.test(origin || '');
      let isSameHostOrigin = false;
      if (serveClient && origin && req.headers.host) {
        try {
          isSameHostOrigin = new URL(origin).host === req.headers.host;
        } catch {
          isSameHostOrigin = false;
        }
      }

      // Allow non-browser requests without Origin, configured origins, same-host single-origin SPA requests, or local dev fallback ports
      if (
        !origin ||
        env.corsOrigins.includes('*') ||
        env.corsOrigins.includes(origin) ||
        isAllowedLocalDevOrigin ||
        isSameHostOrigin
      ) {
        return callback(null, {
          origin: true,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization']
        });
      }
      return callback(Object.assign(new Error('Not allowed by CORS policy.'), { status: 403 }));
    })
  );

  // Enforce JSON payload size cap (100kb) to mitigate unbounded body memory exhaustion
  app.use(express.json({ limit: '100kb' }));

  const generalApiLimiter = apiRateLimiter || createGeneralApiRateLimiter({
    windowMs: env.apiRateLimitWindowMs,
    max: env.apiRateLimitMax
  });
  app.use('/api', generalApiLimiter);

  app.get('/api/health', (req, res) => {
    const dbStatus = getDbStatus();
    res.status(200).json({
      ok: true,
      backend: 'node-express-mongodb',
      env: env.nodeEnv,
      dbStatus,
      dbConnected: dbStatus === 'connected'
    });
  });

  app.get('/api/ready', (req, res) => {
    const dbStatus = getDbStatus();
    const dbConnected = dbStatus === 'connected';
    if (!dbConnected) {
      return res.status(503).json({
        ok: false,
        ready: false,
        backend: 'node-express-mongodb',
        env: env.nodeEnv,
        dbStatus,
        dbConnected: false,
        error: 'Database connection is not ready.'
      });
    }
    return res.status(200).json({
      ok: true,
      ready: true,
      backend: 'node-express-mongodb',
      env: env.nodeEnv,
      dbStatus,
      dbConnected: true
    });
  });

  app.use('/api/public', createPublicRouter({
    UserModel: publicDeps.UserModel || authDeps.UserModel,
    FacilityModel: publicDeps.FacilityModel || facilityDeps.FacilityModel,
    AvailabilityModel: publicDeps.AvailabilityModel || availabilityDeps.AvailabilityModel || facilityDeps.AvailabilityModel,
    TruckModel: publicDeps.TruckModel || truckDeps.TruckModel
  }));
  app.use('/api/auth', createAuthRouter(authDeps));
  app.use('/api/facilities', createFacilityRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...facilityDeps
  }));
  app.use('/api/availability', createAvailabilityRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...availabilityDeps
  }));
  app.use('/api/trucks', createTruckRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...truckDeps
  }));
  app.use('/api/transporter', createTransporterRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...truckDeps
  }));
  app.use('/api/bookings', createBookingRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...bookingDeps
  }));
  app.use('/api/owner', createOwnerRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...bookingDeps
  }));
  app.use('/api/payments', createPaymentRouter({
    UserModel: authDeps.UserModel,
    tokenStore: authDeps.tokenStore,
    jwtSecret: authDeps.jwtOptions?.secret,
    ...paymentDeps
  }));

  if (typeof registerExtraRoutes === 'function') {
    registerExtraRoutes(app);
  }

  // Unknown API route handler
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Optional single-origin SPA serving for built React frontend (client/dist)
  if (serveClient && clientDistPath) {
    const indexHtmlPath = path.join(clientDistPath, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(clientDistPath));
      app.get('*', (req, res, next) => {
        if (req.path === '/api' || req.path.startsWith('/api/')) {
          return next();
        }
        return res.sendFile(indexHtmlPath);
      });
    }
  }

  // Centralized error handler
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload too large.' });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    const status = err.status || err.statusCode || 500;
    const message = status >= 500 && env.nodeEnv === 'production'
      ? 'Internal server error.'
      : (err.message || 'Internal server error.');
    return res.status(status).json({ error: message });
  });

  return app;
}
