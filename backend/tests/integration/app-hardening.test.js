import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { app, createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';

function buildTestApp(configOverrides = {}) {
  return createApp({
    config: {
      ...env,
      ...configOverrides,
    },
    registerRoutes(testApp) {
      testApp.get('/_test/inspect', (req, res) => {
        res.status(200).json({
          cookies: req.cookies,
          ip: req.ip,
        });
      });

      testApp.post('/_test/echo', (req, res) => {
        res.status(200).json({ received: req.body });
      });
    },
  });
}

describe('App-wide security hardening', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('sets Helmet nosniff and strict API-only CSP headers and removes X-Powered-By', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(
      res.headers['content-security-policy']
        .split(';')
        .map((directive) => directive.trim()),
    ).toEqual(["default-src 'none'", "frame-ancestors 'none'"]);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('grants credentialed CORS and X-CSRF-Token preflight only to allowlisted origins', async () => {
    const testApp = buildTestApp({
      corsOrigins: ['https://auctions.gov.eg'],
    });

    const getRes = await request(testApp)
      .get('/_test/inspect')
      .set('Origin', 'https://auctions.gov.eg');

    expect(getRes.status).toBe(200);
    expect(getRes.headers['access-control-allow-origin']).toBe(
      'https://auctions.gov.eg',
    );
    expect(getRes.headers['access-control-allow-credentials']).toBe('true');

    const preflightRes = await request(testApp)
      .options('/_test/echo')
      .set('Origin', 'https://auctions.gov.eg')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, X-CSRF-Token');

    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers['access-control-allow-origin']).toBe(
      'https://auctions.gov.eg',
    );
    expect(preflightRes.headers['access-control-allow-credentials']).toBe(
      'true',
    );
    expect(preflightRes.headers['access-control-allow-headers']).toContain(
      'X-CSRF-Token',
    );
  });

  it('does not reflect disallowed origins or Origin: null in CORS headers', async () => {
    const testApp = buildTestApp({
      corsOrigins: ['https://auctions.gov.eg'],
    });

    for (const badOrigin of ['https://evil.example', 'null']) {
      const res = await request(testApp)
        .get('/_test/inspect')
        .set('Origin', badOrigin);

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    }
  });

  it('parses incoming Cookie headers onto req.cookies via cookie-parser', async () => {
    const testApp = buildTestApp();

    const res = await request(testApp)
      .get('/_test/inspect')
      .set('Cookie', ['sid=abc.secret123', 'theme=light']);

    expect(res.status).toBe(200);
    expect(res.body.cookies).toEqual({
      sid: 'abc.secret123',
      theme: 'light',
    });
  });

  it('enforces the 16kb JSON body limit and rejects malformed JSON cleanly', async () => {
    const testApp = buildTestApp({ nodeEnv: 'production' });

    const okRes = await request(testApp)
      .post('/_test/echo')
      .send({ note: 'small payload' });
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({ received: { note: 'small payload' } });

    const oversizedRes = await request(testApp)
      .post('/_test/echo')
      .send({ padding: 'a'.repeat(20_000) });
    expect(oversizedRes.status).toBe(413);
    expect(oversizedRes.body).toEqual({
      error: 'Request payload too large',
    });

    const malformedRes = await request(testApp)
      .post('/_test/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(malformedRes.status).toBe(400);
    expect(malformedRes.body).toEqual({
      error: 'Malformed JSON request body',
    });
  });

  it('ignores X-Forwarded-For when trustProxy is false and honors it when configured to 1 hop', async () => {
    const directApp = buildTestApp({ trustProxy: false });
    const proxiedApp = buildTestApp({ trustProxy: 1 });

    const directRes = await request(directApp)
      .get('/_test/inspect')
      .set('X-Forwarded-For', '203.0.113.42');
    expect(directRes.status).toBe(200);
    expect(directRes.body.ip).not.toBe('203.0.113.42');

    const proxiedRes = await request(proxiedApp)
      .get('/_test/inspect')
      .set('X-Forwarded-For', '203.0.113.42');
    expect(proxiedRes.status).toBe(200);
    expect(proxiedRes.body.ip).toBe('203.0.113.42');
  });
});
