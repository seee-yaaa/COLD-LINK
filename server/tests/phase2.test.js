import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB, getDbStatus, isDbConnected, redactMongoUri } from '../src/config/db.js';

function makeLogger() {
  const logs = { info: [], error: [] };
  return {
    logs,
    info: (msg) => logs.info.push(String(msg)),
    error: (msg) => logs.error.push(String(msg))
  };
}

test('connectDB rejects missing or blank MONGODB_URI', async () => {
  await assert.rejects(() => connectDB(''), /MONGODB_URI is required/);
  await assert.rejects(() => connectDB('   '), /MONGODB_URI is required/);
});

test('connectDB succeeds with mocked Mongoose, applies timeouts, and never logs URI credentials', async () => {
  const logger = makeLogger();
  let capturedArgs = null;
  const fakeUri = 'mongodb+srv://colduser:superSecretPass123@cluster0.example.mongodb.net/coldlink';

  const mockMongoose = {
    connection: { readyState: 1 },
    async connect(uri, opts) {
      capturedArgs = { uri, opts };
      return { connection: { host: 'cluster0-shard-00-01.mongodb.net', name: 'coldlink' } };
    }
  };

  const conn = await connectDB(fakeUri, {
    mongooseInstance: mockMongoose,
    serverSelectionTimeoutMS: 5000,
    retryDelayMs: 0,
    logger
  });

  assert.equal(conn.connection.name, 'coldlink');
  assert.equal(capturedArgs.uri, fakeUri);
  assert.equal(capturedArgs.opts.serverSelectionTimeoutMS, 5000);
  assert.equal(capturedArgs.opts.connectTimeoutMS, 10000);
  assert.equal(capturedArgs.opts.socketTimeoutMS, 45000);
  assert.equal(logger.logs.info.length, 1);
  assert.match(logger.logs.info[0], /MongoDB connected \(host: cluster0-shard-00-01\.mongodb\.net, db: coldlink\)/);
  assert.equal(logger.logs.info[0].includes('superSecretPass123'), false);
  assert.equal(logger.logs.info[0].includes('mongodb+srv://'), false);
});

test('connectDB retries on transient failure and succeeds when cluster recovers', async () => {
  const logger = makeLogger();
  let attempts = 0;

  const mockMongoose = {
    async connect() {
      attempts += 1;
      if (attempts < 2) {
        throw new Error('Temporary network timeout');
      }
      return { connection: { host: 'cluster0.mongodb.net', name: 'coldlink' } };
    }
  };

  const conn = await connectDB('mongodb+srv://u:p@cluster0.mongodb.net/coldlink', {
    mongooseInstance: mockMongoose,
    maxRetries: 3,
    retryDelayMs: 1,
    logger
  });

  assert.equal(attempts, 2);
  assert.equal(conn.connection.host, 'cluster0.mongodb.net');
  assert.equal(logger.logs.error.length, 1);
  assert.equal(logger.logs.info.length, 1);
});

test('connectDB fails after maxRetries and redacts any credentials in error output', async () => {
  const logger = makeLogger();
  let attempts = 0;

  const mockMongoose = {
    async connect() {
      attempts += 1;
      throw new Error('Auth failed for mongodb+srv://adminUser:mySecret999@cluster0.mongodb.net/coldlink');
    }
  };

  await assert.rejects(
    () =>
      connectDB('mongodb+srv://adminUser:mySecret999@cluster0.mongodb.net/coldlink', {
        mongooseInstance: mockMongoose,
        maxRetries: 2,
        retryDelayMs: 1,
        logger
      }),
    (err) => {
      assert.match(err.message, /MongoDB connection failed after 2 attempt\(s\)/);
      assert.equal(err.message.includes('mySecret999'), false);
      assert.equal(err.message.includes('adminUser'), false);
      assert.match(err.message, /mongodb\+srv:\/\/\*\*\*:\*\*\*@/);
      return true;
    }
  );

  assert.equal(attempts, 2);
  assert.equal(logger.logs.error.length, 2);
  assert.equal(logger.logs.error.join(' ').includes('mySecret999'), false);
});

test('redactMongoUri masks both mongodb:// and mongodb+srv:// credentials', () => {
  assert.equal(
    redactMongoUri('failed mongodb://user:pass@host:27017/db'),
    'failed mongodb://***:***@host:27017/db'
  );
  assert.equal(
    redactMongoUri('failed mongodb+srv://user:pass@cluster.mongodb.net/db'),
    'failed mongodb+srv://***:***@cluster.mongodb.net/db'
  );
});

test('disconnectDB closes connection only when connected and logs graceful shutdown', async () => {
  const logger = makeLogger();
  let disconnected = false;

  await disconnectDB({ connection: { readyState: 0 }, async disconnect() { disconnected = true; } }, logger);
  assert.equal(disconnected, false);
  assert.equal(logger.logs.info.length, 0);

  await disconnectDB({ connection: { readyState: 1 }, async disconnect() { disconnected = true; } }, logger);
  assert.equal(disconnected, true);
  assert.match(logger.logs.info[0], /closed gracefully/);
});

test('getDbStatus and GET /api/health report actual Mongoose connection status', async () => {
  assert.equal(getDbStatus({ connection: { readyState: 0 } }), 'disconnected');
  assert.equal(getDbStatus({ connection: { readyState: 1 } }), 'connected');
  assert.equal(getDbStatus({ connection: { readyState: 2 } }), 'connecting');
  assert.equal(getDbStatus({ connection: { readyState: 3 } }), 'disconnecting');
  assert.equal(isDbConnected({ connection: { readyState: 1 } }), true);
  assert.equal(isDbConnected({ connection: { readyState: 0 } }), false);

  const defaultApp = createApp();
  const resDefault = await request(defaultApp).get('/api/health');
  assert.equal(resDefault.status, 200);
  assert.equal(resDefault.body.dbStatus, 'disconnected');
  assert.equal(resDefault.body.dbConnected, false);

  const connectedApp = createApp({ getDbStatus: () => getDbStatus({ connection: { readyState: 1 } }) });
  const resConnected = await request(connectedApp).get('/api/health');
  assert.equal(resConnected.status, 200);
  assert.equal(resConnected.body.dbStatus, 'connected');
  assert.equal(resConnected.body.dbConnected, true);
});
