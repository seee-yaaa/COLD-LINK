import crypto from 'node:crypto';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

// Ephemeral per-process fallback secret for local dev/test when JWT_SECRET is unset (never a hardcoded literal)
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

export function parseTrustProxy(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return false;
  }
  const trimmed = String(rawValue).trim();
  if (!trimmed || trimmed.toLowerCase() === 'false') {
    return false;
  }
  if (trimmed.toLowerCase() === 'true' || trimmed === '*') {
    throw new Error(
      'TRUST_PROXY cannot be "true" or "*"; configure a non-negative hop count (e.g. 1) or explicit trusted proxy IP/subnet.'
    );
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    return hops === 0 ? false : hops;
  }
  const parts = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length === 1 ? parts[0] : parts;
}

function extractDbNameFromUri(uri) {
  const withoutQuery = String(uri || '').trim().split('?')[0];
  const match = withoutQuery.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^/?#]+)$/i);
  return match ? match[1].trim() : '';
}

export function loadEnv() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number(process.env.PORT || 5000);
  const mongoUri = process.env.MONGODB_URI || '';
  const testMongoUri = process.env.TEST_MONGODB_URI || '';
  let mongoDbName = process.env.MONGODB_DB_NAME ? String(process.env.MONGODB_DB_NAME).trim() : '';
  const jwtSecret = process.env.JWT_SECRET || (nodeEnv === 'production' ? '' : EPHEMERAL_DEV_SECRET);
  const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '7d';
  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:8000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);

  // Demo reset must never be enabled in production, even if ALLOW_DEMO_RESET=true is left in .env
  const allowDemoReset =
    nodeEnv === 'production'
      ? false
      : process.env.ALLOW_DEMO_RESET !== undefined
        ? process.env.ALLOW_DEMO_RESET === 'true'
        : true;

  const demoOtp = process.env.DEMO_OTP ? String(process.env.DEMO_OTP).trim() : '';
  const dbConnectTimeoutMs = Number(process.env.DB_CONNECT_TIMEOUT_MS || 5000);
  const dbMaxRetries = Number(process.env.DB_MAX_RETRIES || 3);
  const apiRateLimitWindowMs = Number(process.env.API_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
  const apiRateLimitMax = Number(process.env.API_RATE_LIMIT_MAX || 120);
  const serveClient = process.env.SERVE_CLIENT === 'true';
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').trim();
  const emailProvider = (process.env.EMAIL_PROVIDER || 'disabled').trim().toLowerCase();
  const emailFrom = (process.env.EMAIL_FROM || 'ColdLink <no-reply@coldlink.local>').trim();
  const resendApiKey = process.env.RESEND_API_KEY ? String(process.env.RESEND_API_KEY).trim() : '';
  const emailWebhookUrl = process.env.EMAIL_WEBHOOK_URL ? String(process.env.EMAIL_WEBHOOK_URL).trim() : '';
  const resetTokenTtlMinutes = Number(process.env.RESET_TOKEN_TTL_MINUTES || 30);

  if (Number.isNaN(port) || port <= 0) {
    throw new Error('PORT must be a positive number.');
  }
  if (Number.isNaN(dbConnectTimeoutMs) || dbConnectTimeoutMs <= 0) {
    throw new Error('DB_CONNECT_TIMEOUT_MS must be a positive number.');
  }
  if (Number.isNaN(dbMaxRetries) || dbMaxRetries < 1) {
    throw new Error('DB_MAX_RETRIES must be at least 1.');
  }
  if (Number.isNaN(apiRateLimitWindowMs) || apiRateLimitWindowMs <= 0) {
    throw new Error('API_RATE_LIMIT_WINDOW_MS must be a positive number.');
  }
  if (Number.isNaN(apiRateLimitMax) || apiRateLimitMax <= 0) {
    throw new Error('API_RATE_LIMIT_MAX must be a positive number.');
  }
  if (Number.isNaN(resetTokenTtlMinutes) || resetTokenTtlMinutes <= 0) {
    throw new Error('RESET_TOKEN_TTL_MINUTES must be a positive number.');
  }

  if (nodeEnv === 'production') {
    if (!mongoUri) {
      throw new Error('MONGODB_URI is required in production.');
    }
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters in production.');
    }
    const uriDb = extractDbNameFromUri(mongoUri);
    const effectiveProdDb = mongoDbName || uriDb || 'coldlink_prod';
    if (effectiveProdDb === 'coldlink_dev' || effectiveProdDb === 'coldlink_test' || effectiveProdDb === 'test') {
      throw new Error('Production database cannot point to coldlink_dev, coldlink_test, or test.');
    }
    if (!mongoDbName && !uriDb) {
      mongoDbName = 'coldlink_prod';
    }
  }

  return {
    nodeEnv,
    port,
    mongoUri,
    testMongoUri,
    mongoDbName,
    jwtSecret,
    jwtExpiresIn,
    corsOrigins,
    trustProxy,
    allowDemoReset,
    demoOtp,
    dbConnectTimeoutMs,
    dbMaxRetries,
    apiRateLimitWindowMs,
    apiRateLimitMax,
    serveClient,
    clientUrl,
    emailProvider,
    emailFrom,
    resendApiKey,
    emailWebhookUrl,
    resetTokenTtlMinutes
  };
}

export function resolveMongoUri(targetEnv = env.nodeEnv, cfg = env) {
  if (targetEnv === 'test') {
    return cfg.testMongoUri || '';
  }
  return cfg.mongoUri || '';
}

export const env = loadEnv();
