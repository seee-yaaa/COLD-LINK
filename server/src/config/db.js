import mongoose from 'mongoose';
import { env, resolveMongoUri } from './env.js';

const READY_STATE_MAP = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

export function redactMongoUri(input) {
  return String(input || '').replace(
    /(mongodb(?:\+srv)?:\/\/)([^@\s]+)(@)/gi,
    '$1***:***$3'
  );
}

export function getDbStatus(mongooseInstance = mongoose) {
  const state = mongooseInstance?.connection?.readyState;
  return READY_STATE_MAP[state] ?? 'disconnected';
}

export function isDbConnected(mongooseInstance = mongoose) {
  return mongooseInstance?.connection?.readyState === 1;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectDB(uri = resolveMongoUri(), options = {}) {
  const {
    mongooseInstance = mongoose,
    dbName = env.nodeEnv === 'test' ? '' : (env.mongoDbName || ''),
    maxRetries = env.dbMaxRetries ?? 3,
    retryDelayMs = 1000,
    serverSelectionTimeoutMS = env.dbConnectTimeoutMs ?? 5000,
    connectTimeoutMS = 10000,
    socketTimeoutMS = 45000,
    logger = console
  } = options;

  const trimmedUri = String(uri || '').trim();
  if (!trimmedUri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB.');
  }

  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const conn = await mongooseInstance.connect(trimmedUri, {
        serverSelectionTimeoutMS,
        connectTimeoutMS,
        socketTimeoutMS,
        ...(dbName ? { dbName } : {})
      });
      const host = conn?.connection?.host || 'atlas-cluster';
      const connectedDbName = conn?.connection?.name || 'coldlink';
      logger.info(`MongoDB connected (host: ${host}, db: ${connectedDbName})`);
      return conn;
    } catch (err) {
      lastError = err;
      const safeMsg = redactMongoUri(err?.message || 'Unknown MongoDB connection error');
      logger.error(`MongoDB connection attempt ${attempt}/${maxRetries} failed: ${safeMsg}`);
      if (attempt < maxRetries && retryDelayMs > 0) {
        await sleep(retryDelayMs * attempt);
      }
    }
  }

  const finalMsg = redactMongoUri(lastError?.message || 'Unable to connect to MongoDB.');
  throw new Error(`MongoDB connection failed after ${maxRetries} attempt(s): ${finalMsg}`);
}

export async function disconnectDB(mongooseInstance = mongoose, logger = console) {
  if (!mongooseInstance?.connection || mongooseInstance.connection.readyState === 0) {
    return;
  }
  await mongooseInstance.disconnect();
  logger.info('MongoDB connection closed gracefully.');
}
