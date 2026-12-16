import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { registerIndividual } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';

describe('Auth rate limiters integration', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces per-IP registration rate limit with 429 and Retry-After', async () => {
    const rateLimitedApp = createApp({
      rateLimitOverrides: {
        register: { windowMs: 60_000, limit: 2 },
      },
    });

    const first = await request(rateLimitedApp)
      .post('/api/auth/register')
      .send({});
    const second = await request(rateLimitedApp)
      .post('/api/auth/register')
      .send({});
    const third = await request(rateLimitedApp)
      .post('/api/auth/register')
      .send({});

    expect(first.status).toBe(400);
    expect(second.status).toBe(400);
    expect(third.status).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(third.body).toEqual({
      error: expect.any(String),
    });
  });

  it('enforces per-(IP + email) failed-login limit without locking out a second user on the same IP', async () => {
    // Keep loginIp high enough that only the per-(IP + email) bucket trips.
    const rateLimitedApp = createApp({
      rateLimitOverrides: {
        loginIp: { windowMs: 60_000, limit: 20 },
        loginAccount: { windowMs: 60_000, limit: 2 },
      },
    });

    const userAPass = 'UserA Strong Passphrase 2026!';
    const userBPass = 'UserB Strong Passphrase 2026!';

    await registerIndividual(
      {
        email: 'user.a@example.test',
        username: 'user_a_bidder',
        password: userAPass,
        nationalId: '29701010000001',
      },
      rateLimitedApp,
    );
    await registerIndividual(
      {
        email: 'user.b@example.test',
        username: 'user_b_bidder',
        password: userBPass,
        nationalId: '29701010000002',
      },
      rateLimitedApp,
    );

    // Successful logins do NOT count toward the failed-attempt account limiter
    for (let i = 0; i < 3; i += 1) {
      const ok = await request(rateLimitedApp).post('/api/auth/login').send({
        email: 'user.a@example.test',
        password: userAPass,
      });
      expect(ok.status).toBe(200);
    }

    // Two failed attempts exhaust User A's (IP + email) bucket
    for (let i = 0; i < 2; i += 1) {
      const fail = await request(rateLimitedApp).post('/api/auth/login').send({
        email: 'user.a@example.test',
        password: 'wrong-password-1234',
      });
      expect(fail.status).toBe(401);
    }

    // Third attempt for User A (even different casing) -> 429 + Retry-After
    const blockedA = await request(rateLimitedApp)
      .post('/api/auth/login')
      .send({
        email: 'USER.A@EXAMPLE.TEST',
        password: userAPass,
      });
    expect(blockedA.status).toBe(429);
    expect(Number(blockedA.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // User B on the exact same IP is NOT locked out
    const okB = await request(rateLimitedApp).post('/api/auth/login').send({
      email: 'user.b@example.test',
      password: userBPass,
    });
    expect(okB.status).toBe(200);
  });

  it('enforces per-IP login rate limit across different accounts', async () => {
    // Keep loginAccount high enough that only the per-IP bucket trips.
    const rateLimitedApp = createApp({
      rateLimitOverrides: {
        loginIp: { windowMs: 60_000, limit: 2 },
        loginAccount: { windowMs: 60_000, limit: 10 },
      },
    });

    const first = await request(rateLimitedApp)
      .post('/api/auth/login')
      .send({ email: 'one@example.test', password: 'some-password' });
    const second = await request(rateLimitedApp)
      .post('/api/auth/login')
      .send({ email: 'two@example.test', password: 'some-password' });
    const third = await request(rateLimitedApp)
      .post('/api/auth/login')
      .send({ email: 'three@example.test', password: 'some-password' });

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(third.status).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThanOrEqual(1);
  });

  it('enforces per-user change-password rate limit without affecting another user on the same IP', async () => {
    const rateLimitedApp = createApp({
      rateLimitOverrides: {
        changePassword: { windowMs: 60_000, limit: 2 },
      },
    });

    const userA = await registerIndividual(
      {
        email: 'cp.a@example.test',
        username: 'cp_user_a',
        password: 'ChangePass A Original 2026!',
        nationalId: '29801010000001',
      },
      rateLimitedApp,
    );
    const userB = await registerIndividual(
      {
        email: 'cp.b@example.test',
        username: 'cp_user_b',
        password: 'ChangePass B Original 2026!',
        nationalId: '29801010000002',
      },
      rateLimitedApp,
    );

    for (let i = 0; i < 2; i += 1) {
      const attempt = await request(rateLimitedApp)
        .post('/api/auth/change-password')
        .set('Cookie', [userA.cookie])
        .set('X-CSRF-Token', userA.csrfToken)
        .send({
          currentPassword: 'wrong-password',
          newPassword: 'Another Strong Passphrase 2027!',
        });
      expect(attempt.status).toBe(401);
    }

    const blockedA = await request(rateLimitedApp)
      .post('/api/auth/change-password')
      .set('Cookie', [userA.cookie])
      .set('X-CSRF-Token', userA.csrfToken)
      .send({
        currentPassword: 'ChangePass A Original 2026!',
        newPassword: 'Another Strong Passphrase 2027!',
      });
    expect(blockedA.status).toBe(429);
    expect(Number(blockedA.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // User B on the same IP can still change their password cleanly
    const okB = await request(rateLimitedApp)
      .post('/api/auth/change-password')
      .set('Cookie', [userB.cookie])
      .set('X-CSRF-Token', userB.csrfToken)
      .send({
        currentPassword: 'ChangePass B Original 2026!',
        newPassword: 'ChangePass B Updated 2027!',
      });
    expect(okB.status).toBe(200);
  });
});
