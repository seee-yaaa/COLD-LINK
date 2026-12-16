import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);

export async function startServer({
  config = env,
  connect = connectDB,
  disconnect = disconnectDB,
  appFactory = createApp,
  logger = console,
  exit = process.exit,
  shutdownTimeoutMs = 10_000,
  registerSignals = true
} = {}) {
  try {
    await connect(config.mongoUri);
  } catch (err) {
    logger.error(`Startup aborted: ${err.message}`);
    exit(1);
    return null;
  }

  const app = appFactory();
  const server = app.listen(config.port, () => {
    logger.info(`ColdLink server listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });

  let shuttingDown = false;
  const shutdown = async (signal, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}. Shutting down ColdLink server gracefully...`);

    const forceTimer = setTimeout(() => {
      logger.error(`Graceful shutdown timed out after ${shutdownTimeoutMs}ms; forcing exit.`);
      exit(1);
    }, shutdownTimeoutMs);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }

    server.close(async () => {
      clearTimeout(forceTimer);
      try {
        await disconnect();
        exit(exitCode);
      } catch (err) {
        logger.error(`Error closing MongoDB connection: ${err.message}`);
        exit(1);
      }
    });
  };

  server.on('error', async (err) => {
    if (err?.code === 'EADDRINUSE') {
      logger.error(`Port ${config.port} is already in use (EADDRINUSE). Stop the conflicting process or change PORT.`);
    } else {
      logger.error(`HTTP server failed to start: ${err?.message || err}`);
    }
    try {
      await disconnect();
    } catch (disconnectErr) {
      logger.error(`Error closing MongoDB connection after listen failure: ${disconnectErr.message}`);
    }
    exit(1);
  });

  if (registerSignals) {
    process.on('SIGINT', () => shutdown('SIGINT', 0));
    process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  }

  return { app, server, shutdown };
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCliEntry) {
  startServer();
}
