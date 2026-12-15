import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import { authenticate } from '../../src/middlewares/authenticate.js';
import { requireActiveAccount } from '../../src/middlewares/requireActiveAccount.js';
import { requireRole } from '../../src/middlewares/requireRole.js';
import { requireVerifiedBidder } from '../../src/middlewares/requireVerifiedBidder.js';
import { verifyCsrf } from '../../src/middlewares/verifyCsrf.js';
import { verifyOriginAndContentType } from '../../src/middlewares/verifyOriginAndContentType.js';
import { seedSessionForUser } from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
} from '../helpers/factories.js';

function buildProtectedApp(configOverrides = {}) {
  const config = {
    ...env,
    corsOrigins: ['https://auctions.gov.eg'],
    ...configOverrides,
  };

  return createApp({
    config,
    registerRoutes(app) {
      app.get('/_test/me', authenticate, (req, res) => {
        res.status(200).json({ user: req.user, session: req.session });
      });

      app.get(
        '/_test/admin-only',
        authenticate,
        requireRole('ADMIN'),
        (_req, res) => {
          res.status(200).json({ ok: true });
        },
      );

      app.get(
        '/_test/verified-bidder',
        authenticate,
        requireVerifiedBidder,
        (_req, res) => {
          res.status(200).json({ ok: true });
        },
      );

      app.post('/_test/mutate', authenticate, verifyCsrf, (_req, res) => {
        res.status(200).json({ mutated: true });
      });

      app.post(
        '/_test/active-mutate',
        authenticate,
        requireActiveAccount,
        verifyCsrf,
        (_req, res) => {
          res.status(200).json({ mutated: true });
        },
      );

      app.post(
        '/_test/public-auth',
        verifyOriginAndContentType,
        (_req, res) => {
          res.status(200).json({ accepted: true });
        },
      );
    },
  });
}

describe('Auth & security middlewares integration', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('authenticates valid cookies and attaches safe req.user fields without password', async () => {
    const testApp = buildProtectedApp();
    const dealer = await createBidder({
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      taxCardExpiryDate: '2030-12-31',
    });
    const tokens = await seedSessionForUser(dealer.userId);

    const res = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.cookieValue}`]);

    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({
      userId: dealer.userId,
      email: dealer.email,
      username: expect.any(String),
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      taxCardExpiryDate: '2030-12-31',
    });
    expect('password' in res.body.user).toBe(false);
    expect(res.body.session).toEqual({
      sessionId: tokens.sessionId,
      csrfToken: tokens.csrfToken,
    });
  });

  it('rejects missing, malformed, unknown, tampered, and non-cookie session tokens with 401', async () => {
    const testApp = buildProtectedApp();
    const admin = await createAdmin();
    const tokens = await seedSessionForUser(admin.userId);

    const missingRes = await request(testApp).get('/_test/me');
    expect(missingRes.status).toBe(401);

    const queryOnlyRes = await request(testApp).get(
      `/_test/me?sid=${encodeURIComponent(tokens.cookieValue)}`,
    );
    expect(queryOnlyRes.status).toBe(401);

    const malformedRes = await request(testApp)
      .get('/_test/me')
      .set('Cookie', ['sid=malformed-without-dot']);
    expect(malformedRes.status).toBe(401);

    const unknownRes = await request(testApp)
      .get('/_test/me')
      .set('Cookie', ['sid=unknownSessionId.someSecret']);
    expect(unknownRes.status).toBe(401);

    const tamperedRes = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.sessionId}.tamperedSecretValue`]);
    expect(tamperedRes.status).toBe(401);
  });

  it('deletes idle-expired sessions on demand, clears cookie, and returns 401', async () => {
    const testApp = buildProtectedApp({ sessionIdleTimeoutMinutes: 30 });
    const bidder = await createBidder();
    const tokens = await seedSessionForUser(bidder.userId);

    await pool.query(
      `UPDATE user_sessions
       SET last_active_at = now() - interval '31 minutes'
       WHERE session_id = $1`,
      [tokens.sessionId],
    );

    const res = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.cookieValue}`]);

    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']?.[0]).toContain('sid=;');

    const dbCheck = await pool.query(
      `SELECT session_id FROM user_sessions WHERE session_id = $1`,
      [tokens.sessionId],
    );
    expect(dbCheck.rowCount).toBe(0);
  });

  it('deletes absolute-expired sessions on demand, clears cookie, and returns 401', async () => {
    const testApp = buildProtectedApp();
    const bidder = await createBidder();
    const tokens = await seedSessionForUser(bidder.userId);

    await pool.query(
      `UPDATE user_sessions
       SET created_at = now() - interval '9 hours',
           last_active_at = now() - interval '1 minute',
           expires_at = now() - interval '1 second'
       WHERE session_id = $1`,
      [tokens.sessionId],
    );

    const res = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.cookieValue}`]);

    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']?.[0]).toContain('sid=;');

    const dbCheck = await pool.query(
      `SELECT session_id FROM user_sessions WHERE session_id = $1`,
      [tokens.sessionId],
    );
    expect(dbCheck.rowCount).toBe(0);
  });

  it('throttles sliding last_active_at updates to avoid unnecessary writes on fresh sessions', async () => {
    const testApp = buildProtectedApp({ sessionIdleTimeoutMinutes: 30 });
    const bidder = await createBidder();
    const tokens = await seedSessionForUser(bidder.userId);

    // 1. Fresh session (10s old < 5m throttle): should NOT update last_active_at
    await pool.query(
      `UPDATE user_sessions
       SET last_active_at = now() - interval '10 seconds'
       WHERE session_id = $1`,
      [tokens.sessionId],
    );
    const beforeFresh = await pool.query(
      `SELECT last_active_at FROM user_sessions WHERE session_id = $1`,
      [tokens.sessionId],
    );

    const freshRes = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.cookieValue}`]);
    expect(freshRes.status).toBe(200);

    const afterFresh = await pool.query(
      `SELECT last_active_at FROM user_sessions WHERE session_id = $1`,
      [tokens.sessionId],
    );
    expect(afterFresh.rows[0].last_active_at.getTime()).toBe(
      beforeFresh.rows[0].last_active_at.getTime(),
    );

    // 2. Older active session (10m old >= 5m throttle, < 30m idle): SHOULD update last_active_at
    await pool.query(
      `UPDATE user_sessions
       SET last_active_at = now() - interval '10 minutes'
       WHERE session_id = $1`,
      [tokens.sessionId],
    );
    const beforeStale = await pool.query(
      `SELECT last_active_at FROM user_sessions WHERE session_id = $1`,
      [tokens.sessionId],
    );

    const staleRes = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.cookieValue}`]);
    expect(staleRes.status).toBe(200);

    const afterStale = await pool.query(
      `SELECT last_active_at FROM user_sessions WHERE session_id = $1`,
      [tokens.sessionId],
    );
    expect(afterStale.rows[0].last_active_at.getTime()).toBeGreaterThan(
      beforeStale.rows[0].last_active_at.getTime(),
    );
  });

  it('immediately rejects mid-session SUSPENDED or BANNED accounts with 403 and clears cookie', async () => {
    const testApp = buildProtectedApp();

    for (const status of ['SUSPENDED', 'BANNED']) {
      const bidder = await createBidder();
      const tokens = await seedSessionForUser(bidder.userId);

      await pool.query(
        `UPDATE users SET account_status = $1 WHERE user_id = $2`,
        [status, bidder.userId],
      );

      const res = await request(testApp)
        .get('/_test/me')
        .set('Cookie', [`sid=${tokens.cookieValue}`]);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: 'Account is not active. Please contact support.',
      });
      expect(res.headers['set-cookie']?.[0]).toContain('sid=;');
    }
  });

  it('keeps mid-session DEFAULTED accounts authenticated for read-only routes', async () => {
    const testApp = buildProtectedApp();
    const bidder = await createBidder();
    const tokens = await seedSessionForUser(bidder.userId);

    await pool.query(
      `UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1`,
      [bidder.userId],
    );

    const res = await request(testApp)
      .get('/_test/me')
      .set('Cookie', [`sid=${tokens.cookieValue}`]);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      userId: bidder.userId,
      accountStatus: 'DEFAULTED',
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('enforces requireActiveAccount: ACTIVE passes, DEFAULTED gets 403 with a valid CSRF token', async () => {
    const testApp = buildProtectedApp();
    const activeBidder = await createBidder();
    const defaultedBidder = await createBidder({ accountStatus: 'DEFAULTED' });
    const activeTokens = await seedSessionForUser(activeBidder.userId);
    const defaultedTokens = await seedSessionForUser(defaultedBidder.userId);

    const activeRes = await request(testApp)
      .post('/_test/active-mutate')
      .set('Cookie', [`sid=${activeTokens.cookieValue}`])
      .set('X-CSRF-Token', activeTokens.csrfToken)
      .send({});
    expect(activeRes.status).toBe(200);

    const defaultedRes = await request(testApp)
      .post('/_test/active-mutate')
      .set('Cookie', [`sid=${defaultedTokens.cookieValue}`])
      .set('X-CSRF-Token', defaultedTokens.csrfToken)
      .send({});
    expect(defaultedRes.status).toBe(403);
    expect(defaultedRes.body).toEqual({
      error: 'Account is not active. Please contact support.',
    });
  });

  it('enforces requireRole on protected routes', async () => {
    const testApp = buildProtectedApp();
    const admin = await createAdmin();
    const seller = await createSeller();
    const adminTokens = await seedSessionForUser(admin.userId);
    const sellerTokens = await seedSessionForUser(seller.userId);

    const sellerRes = await request(testApp)
      .get('/_test/admin-only')
      .set('Cookie', [`sid=${sellerTokens.cookieValue}`]);
    expect(sellerRes.status).toBe(403);

    const adminRes = await request(testApp)
      .get('/_test/admin-only')
      .set('Cookie', [`sid=${adminTokens.cookieValue}`]);
    expect(adminRes.status).toBe(200);
  });

  it('enforces requireVerifiedBidder including expired Dealer tax cards', async () => {
    const testApp = buildProtectedApp();
    const pendingBidder = await createBidder({ verificationStatus: 'PENDING' });
    const expiredDealer = await createBidder({
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      taxCardExpiryDate: '2020-01-01',
    });
    const validDealer = await createBidder({
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      taxCardExpiryDate: '2030-12-31',
    });

    const pendingTokens = await seedSessionForUser(pendingBidder.userId);
    const expiredDealerTokens = await seedSessionForUser(expiredDealer.userId);
    const validDealerTokens = await seedSessionForUser(validDealer.userId);

    const pendingRes = await request(testApp)
      .get('/_test/verified-bidder')
      .set('Cookie', [`sid=${pendingTokens.cookieValue}`]);
    expect(pendingRes.status).toBe(403);

    const expiredRes = await request(testApp)
      .get('/_test/verified-bidder')
      .set('Cookie', [`sid=${expiredDealerTokens.cookieValue}`]);
    expect(expiredRes.status).toBe(403);

    const validRes = await request(testApp)
      .get('/_test/verified-bidder')
      .set('Cookie', [`sid=${validDealerTokens.cookieValue}`]);
    expect(validRes.status).toBe(200);
  });

  it('enforces verifyCsrf on authenticated mutations', async () => {
    const testApp = buildProtectedApp();
    const bidder = await createBidder();
    const tokens = await seedSessionForUser(bidder.userId);

    const missingCsrf = await request(testApp)
      .post('/_test/mutate')
      .set('Cookie', [`sid=${tokens.cookieValue}`])
      .send({});
    expect(missingCsrf.status).toBe(403);

    const wrongCsrf = await request(testApp)
      .post('/_test/mutate')
      .set('Cookie', [`sid=${tokens.cookieValue}`])
      .set('X-CSRF-Token', 'wrong-token')
      .send({});
    expect(wrongCsrf.status).toBe(403);

    const validCsrf = await request(testApp)
      .post('/_test/mutate')
      .set('Cookie', [`sid=${tokens.cookieValue}`])
      .set('X-CSRF-Token', tokens.csrfToken)
      .send({});
    expect(validCsrf.status).toBe(200);
  });

  it('enforces verifyOriginAndContentType on public auth routes', async () => {
    const testApp = buildProtectedApp();

    const formPost = await request(testApp)
      .post('/_test/public-auth')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('email=a@b.com');
    expect(formPost.status).toBe(415);

    const nullOriginPost = await request(testApp)
      .post('/_test/public-auth')
      .set('Origin', 'null')
      .send({ email: 'a@b.com' });
    expect(nullOriginPost.status).toBe(403);

    const evilOriginPost = await request(testApp)
      .post('/_test/public-auth')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.com' });
    expect(evilOriginPost.status).toBe(403);

    const trustedPost = await request(testApp)
      .post('/_test/public-auth')
      .set('Origin', 'https://auctions.gov.eg')
      .send({ email: 'a@b.com' });
    expect(trustedPost.status).toBe(200);
  });
});
