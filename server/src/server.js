import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';

async function startServer() {
  try {
    await connectDB(env.mongoUri);
  } catch (err) {
    console.error(`Startup aborted: ${err.message}`);
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`ColdLink Express server listening on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}. Shutting down ColdLink server gracefully...`);
    server.close(async () => {
      try {
        await disconnectDB();
        process.exit(0);
      } catch (err) {
        console.error(`Error closing MongoDB connection: ${err.message}`);
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer();
