import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

describe('HTTP baseline endpoints', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('GET /health returns 200 and confirms database connectivity', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'connected' });
  });

  it('unknown routes return 404 JSON error', async () => {
    const res = await request(app).get('/route-that-does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });
});
