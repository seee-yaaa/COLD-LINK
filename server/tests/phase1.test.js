import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnv, parseTrustProxy, resolveMongoUri } from '../src/config/env.js';
import { createGeneralApiRateLimiter } from '../src/middleware/rateLimit.js';

const app = createApp({ getDbStatus: () => 'disconnected' });

const ENV_KEYS = [
  'PORT',
  'NODE_ENV',
  'MONGODB_URI',
  'MONGODB_DB_NAME',
  'TEST_MONGODB_URI',
  'JWT_SECRET',
  'JWT_EXPIRES_IN',
  'CORS_ORIGIN',
  'TRUST_PROXY',
  'API_RATE_LIMIT_WINDOW_MS',
  'API_RATE_LIMIT_MAX',
  'SERVE_CLIENT',
  'ALLOW_DEMO_RESET',
  'DEMO_OTP',
  'DB_CONNECT_TIMEOUT_MS',
  'DB_MAX_RETRIES'
];

test('loadEnv loads defaults in non-production and rejects invalid configs', () => {
  const saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  try {
    const devCfg = loadEnv();
    assert.equal(devCfg.port, 5000);
    assert.equal(devCfg.nodeEnv, 'development');
    assert.equal(devCfg.allowDemoReset, true);
    assert.equal(devCfg.demoOtp, '');
    assert.ok(devCfg.jwtSecret.length >= 32);

    process.env.PORT = 'invalid';
    assert.throws(() => loadEnv(), /PORT must be a positive number/);

    process.env.PORT = '5000';
    process.env.NODE_ENV = 'production';
    delete process.env.MONGODB_URI;
    assert.throws(() => loadEnv(), /MONGODB_URI is required in production/);

    process.env.MONGODB_URI = 'mongodb+srv://user:pass@cluster.mongodb.net/coldlink';
    process.env.JWT_SECRET = 'too-short';
    assert.throws(() => loadEnv(), /JWT_SECRET must be at least 32 characters/);

    process.env.JWT_SECRET = 'a-very-secure-production-secret-32-chars-min';
    process.env.TEST_MONGODB_URI = 'mongodb+srv://user:pass@cluster.mongodb.net/coldlink_test';
    const prodCfg = loadEnv();
    assert.equal(prodCfg.nodeEnv, 'production');
    assert.equal(prodCfg.allowDemoReset, false);
    assert.equal(prodCfg.demoOtp, '');
    assert.equal(resolveMongoUri('development', prodCfg), 'mongodb+srv://user:pass@cluster.mongodb.net/coldlink');
    assert.equal(resolveMongoUri('test', prodCfg), 'mongodb+srv://user:pass@cluster.mongodb.net/coldlink_test');

    // Confirm ALLOW_DEMO_RESET=true cannot accidentally enable demo reset in production
    process.env.ALLOW_DEMO_RESET = 'true';
    const prodWithEnvFlag = loadEnv();
    assert.equal(prodWithEnvFlag.allowDemoReset, false);

    // Production URI omitting database path defaults mongoDbName to coldlink_prod (never Atlas "test")
    process.env.MONGODB_URI = 'mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true';
    const prodDefaultDb = loadEnv();
    assert.equal(prodDefaultDb.mongoDbName, 'coldlink_prod');

    // Production refuses to target coldlink_dev or coldlink_test
    process.env.MONGODB_URI = 'mongodb+srv://user:pass@cluster.mongodb.net/coldlink_dev';
    assert.throws(() => loadEnv(), /Production database cannot point to/);
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  }
});

test('GET /api/health returns 200 and Express backend metadata', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.backend, 'node-express-mongodb');
  assert.equal(res.body.dbStatus, 'disconnected');
  assert.ok(res.headers['x-content-type-options'], 'Expected Helmet security header');
});

test('GET /api/unknown returns 404 JSON error', async () => {
  const res = await request(app).get('/api/unknown-route');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'API endpoint not found.');
});

test('CORS allows configured origin and blocks disallowed origin', async () => {
  const allowed = await request(app)
    .get('/api/health')
    .set('Origin', 'http://localhost:5173');
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');

  const fallbackDevPort = await request(app)
    .get('/api/health')
    .set('Origin', 'http://localhost:5175');
  assert.equal(fallbackDevPort.status, 200);
  assert.equal(fallbackDevPort.headers['access-control-allow-origin'], 'http://localhost:5175');

  const blocked = await request(app)
    .get('/api/health')
    .set('Origin', 'https://malicious.example.com');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, 'Not allowed by CORS policy.');
});

test('Rejects malformed JSON and payloads exceeding 100kb', async () => {
  const badJson = await request(app)
    .post('/api/health')
    .set('Content-Type', 'application/json')
    .send('{bad json');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error, 'Invalid JSON request body.');

  const hugePayload = { data: 'x'.repeat(120 * 1024) };
  const tooLarge = await request(app)
    .post('/api/health')
    .send(hugePayload);
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.error, 'Request payload too large.');
});

test('parseTrustProxy parses safe values and rejects blindly trusting arbitrary X-Forwarded-For', () => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('0'), false);
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy('loopback'), 'loopback');
  assert.deepEqual(parseTrustProxy('127.0.0.1, 10.0.0.0/8'), ['127.0.0.1', '10.0.0.0/8']);

  assert.throws(() => parseTrustProxy('true'), /TRUST_PROXY cannot be "true" or "\*"/);
  assert.throws(() => parseTrustProxy('*'), /TRUST_PROXY cannot be "true" or "\*"/);
});

test('GET /api/ready returns 503 when database is disconnected and 200 when connected', async () => {
  const disconnectedRes = await request(app).get('/api/ready');
  assert.equal(disconnectedRes.status, 503);
  assert.equal(disconnectedRes.body.ok, false);
  assert.equal(disconnectedRes.body.ready, false);
  assert.equal(disconnectedRes.body.dbConnected, false);

  const readyApp = createApp({ getDbStatus: () => 'connected' });
  const readyRes = await request(readyApp).get('/api/ready');
  assert.equal(readyRes.status, 200);
  assert.equal(readyRes.body.ok, true);
  assert.equal(readyRes.body.ready, true);
  assert.equal(readyRes.body.dbConnected, true);
});

test('General API rate limiter enforces 429 on /api/*, honors trustProxy, and skips /api/health and /api/ready', async () => {
  const limitedApp = createApp({
    getDbStatus: () => 'connected',
    trustProxy: 1,
    apiRateLimiter: createGeneralApiRateLimiter({ windowMs: 60_000, max: 2 })
  });

  // Client A uses up its 2 requests on /api/unknown
  assert.equal((await request(limitedApp).get('/api/unknown-1').set('X-Forwarded-For', '203.0.113.10')).status, 404);
  assert.equal((await request(limitedApp).get('/api/unknown-2').set('X-Forwarded-For', '203.0.113.10')).status, 404);
  const throttled = await request(limitedApp).get('/api/unknown-3').set('X-Forwarded-For', '203.0.113.10');
  assert.equal(throttled.status, 429);
  assert.match(throttled.body.error, /Too many API requests/);

  // Health & readiness probes remain exempt even from the same IP
  assert.equal((await request(limitedApp).get('/api/health').set('X-Forwarded-For', '203.0.113.10')).status, 200);
  assert.equal((await request(limitedApp).get('/api/ready').set('X-Forwarded-For', '203.0.113.10')).status, 200);

  // Client B behind proxy has an independent rate-limit bucket
  assert.equal((await request(limitedApp).get('/api/unknown-1').set('X-Forwarded-For', '203.0.113.11')).status, 404);
});

test('Express serveClient serves SPA fallback for nested routes without intercepting /api/*', async () => {
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'coldlink-dist-'));
  try {
    fs.writeFileSync(path.join(tmpDist, 'index.html'), '<!doctype html><html><body><div id="root">SPA</div></body></html>');
    const spaApp = createApp({
      getDbStatus: () => 'connected',
      serveClient: true,
      clientDistPath: tmpDist
    });

    const nestedRefresh = await request(spaApp).get('/farmer/bookings');
    assert.equal(nestedRefresh.status, 200);
    assert.match(nestedRefresh.text, /<div id="root">SPA<\/div>/);

    const apiMissing = await request(spaApp).get('/api/nonexistent');
    assert.equal(apiMissing.status, 404);
    assert.equal(apiMissing.body.error, 'API endpoint not found.');

    const sameOriginPost = await request(spaApp)
      .post('/api/health')
      .set('Host', 'coldlink.onrender.com')
      .set('Origin', 'https://coldlink.onrender.com');
    assert.notEqual(sameOriginPost.status, 403);
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
