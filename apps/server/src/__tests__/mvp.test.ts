import http from 'node:http';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEnv, redactMongoUri, resetEnvCache } from '../config/env.js';
import { signAccessToken, verifyAccessToken } from '../modules/auth/token.service.js';
import { defaultOutboxWorker } from '../shared/outbox.worker.js';
import { defaultScheduledWorker } from '../shared/scheduled.worker.js';

let app: Express;
let server: http.Server;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/medicore_test';
  process.env.JWT_ACCESS_SECRET = 'test_secret_key_that_is_at_least_32_characters_long';
  resetEnvCache();

  const { createApp } = await import('../app.js');
  app = createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
}, 30000);

afterAll(async () => {
  await defaultOutboxWorker.stop();
  defaultScheduledWorker.stop();
  if (server?.listening) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

describe('MEDICORE Server Unit & Env Guard Tests', () => {
  it('signs and verifies JWT access tokens', () => {
    const token = signAccessToken({ sub: 'u1', orgId: 'o1', authVersion: 1 });
    expect(verifyAccessToken(token).sub).toBe('u1');
  });

  it('blocks silent MongoDB Atlas fallback in development mode and redacts credentials', () => {
    expect(redactMongoUri('mongodb+srv://alice:s3cr3t@cluster0.xyz.mongodb.net/db')).toBe(
      'mongodb+srv://alice:[REDACTED]@cluster0.xyz.mongodb.net/db'
    );
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        MONGODB_URI: 'mongodb+srv://alice:s3cr3t@cluster0.xyz.mongodb.net/medicore',
        JWT_ACCESS_SECRET: 'test_secret_key_that_is_at_least_32_characters_long',
      })
    ).toThrow(/Blocked unexpected MongoDB Atlas URI/i);
  });

  it('returns 404 JSON with X-Request-Id on unknown routes promptly', async () => {
    const t0 = Date.now();
    const res = await request(server).get('/api/v1/unknown').set('Connection', 'close');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/i);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('keeps background workers stopped in test app creation', () => {
    expect(defaultScheduledWorker.getStatus().running).toBe(false);
    expect(server.listening).toBe(true);
  });
});
