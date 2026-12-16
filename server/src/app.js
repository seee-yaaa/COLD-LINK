import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { getDbStatus as defaultGetDbStatus } from './config/db.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createFacilityRouter } from './routes/facilityRoutes.js';
import { createAvailabilityRouter } from './routes/availabilityRoutes.js';
import { createTruckRouter } from './routes/truckRoutes.js';
import { createTransporterRouter } from './routes/transporterRoutes.js';
import { createBookingRouter } from './routes/bookingRoutes.js';
import { createOwnerRouter } from './routes/ownerRoutes.js';
import { createPaymentRouter } from './routes/paymentRoutes.js';
import { createPublicRouter } from './routes/publicRoutes.js';

export function createApp({
  getDbStatus = defaultGetDbStatus,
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

  app.use(helmet());

  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser / same-origin requests without Origin header, or configured origins
        if (!origin || env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(Object.assign(new Error('Not allowed by CORS policy.'), { status: 403 }));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization']
    })
  );

  // Enforce JSON payload size cap (100kb) to mitigate unbounded body memory exhaustion
  app.use(express.json({ limit: '100kb' }));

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
