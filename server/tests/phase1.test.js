import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnv, resolveMongoUri } from '../src/config/env.js';

const app = createApp({ getDbStatus: () => 'disconnected' });

test('loadEnv loads defaults in non-production and rejects invalid configs', () => {
  const saved = { ...process.env };
  try {
    delete process.env.PORT;
    delete process.env.NODE_ENV;
    delete process.env.MONGODB_URI;
    delete process.env.JWT_SECRET;
    delete process.env.DEMO_OTP;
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
  } finally {
    process.env = saved;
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
