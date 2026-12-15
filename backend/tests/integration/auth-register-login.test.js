import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app, createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import {
  extractCookiePair,
  validDealerPayload,
  validIndividualPayload,
} from '../helpers/auth.js';
import { resetDatabase } from '../helpers/db.js';

describe('Auth register, login, and /me integration', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('registers an INDIVIDUAL bidder atomically, sets HttpOnly cookie, and works with GET /api/auth/me', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send(validIndividualPayload());

    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.csrfToken).toEqual(expect.any(String));
    expect(res.body.user).toEqual({
      userId: expect.any(String),
      email: 'ahmed.bidder@example.test',
      username: 'ahmed_bidder',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
    });
    expect('password' in res.body.user).toBe(false);

    const setCookie = res.headers['set-cookie']?.[0] || '';
    expect(setCookie).toMatch(/^sid=[^;]+\.[^;]+/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).not.toContain('Max-Age=');
    expect(setCookie).not.toContain('Expires=');

    const dbUser = await pool.query(
      `SELECT password FROM users WHERE user_id = $1`,
      [res.body.user.userId],
    );
    expect(dbUser.rows[0].password).toMatch(/^\$argon2id\$/);

    const cookiePair = extractCookiePair(res.headers['set-cookie']);
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [cookiePair]);

    expect(meRes.status).toBe(200);
    expect(meRes.headers['cache-control']).toBe('no-store');
    expect(meRes.body).toEqual({
      user: res.body.user,
      csrfToken: res.body.csrfToken,
    });
  });

  it('registers a DEALER bidder with future taxCardExpiryDate', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send(validDealerPayload());

    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.user).toEqual({
      userId: expect.any(String),
      email: 'dealer.corp@example.test',
      username: 'nile_motors',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      bidderType: 'DEALER',
      verificationStatus: 'PENDING',
      taxCardExpiryDate: '2030-12-31',
    });

    const dealerRow = await pool.query(
      `SELECT company_name, commercial_register_no, tax_register_no
       FROM dealer_bidder
       WHERE user_id = $1`,
      [res.body.user.userId],
    );
    expect(dealerRow.rows[0]).toEqual({
      company_name: 'Nile Auto Trading LLC',
      commercial_register_no: 'CR-2026-001',
      tax_register_no: 'TR-2026-001',
    });
  });

  it('rejects mass assignment, weak/blocklisted passwords, and invalid or non-future dealer tax card dates with 400', async () => {
    const badPayloads = [
      validIndividualPayload({ userRole: 'ADMIN' }),
      validIndividualPayload({ verificationStatus: 'VERIFIED' }),
      validIndividualPayload({ accountStatus: 'ACTIVE' }),
      validIndividualPayload({ password: 'too-short-1' }),
      validIndividualPayload({ password: 'x'.repeat(129) }),
      validIndividualPayload({ password: 'QWERTY123456' }),
      validIndividualPayload({ password: 'My-ahmed.bidder-2026!' }),
      validIndividualPayload({ password: 'My-AHMED_BIDDER-2026!' }),
      validDealerPayload({ taxCardExpiryDate: '2020-01-01' }),
      validDealerPayload({
        taxCardExpiryDate: new Date().toISOString().slice(0, 10),
      }),
      validDealerPayload({ taxCardExpiryDate: '2030-02-30' }),
    ];

    for (const payload of badPayloads) {
      const res = await request(app).post('/api/auth/register').send(payload);
      expect(res.status).toBe(400);
    }

    const userCount = await pool.query(`SELECT COUNT(*)::int AS c FROM users`);
    expect(userCount.rows[0].c).toBe(0);
  });

  it('returns identical generic 409 on duplicate email/IDs and rolls back atomically with zero orphan rows', async () => {
    const firstInd = await request(app)
      .post('/api/auth/register')
      .send(validIndividualPayload());
    expect(firstInd.status).toBe(201);

    const firstDealer = await request(app)
      .post('/api/auth/register')
      .send(validDealerPayload());
    expect(firstDealer.status).toBe(201);

    const conflictPayloads = [
      // Duplicate email (different casing)
      validIndividualPayload({
        email: 'AHMED.BIDDER@EXAMPLE.TEST',
        nationalId: '29501019999991',
      }),
      // Duplicate nationalId (brand-new email)
      validIndividualPayload({
        email: 'second.ind@example.test',
        username: 'second_ind',
      }),
      // Duplicate commercialRegisterNo (brand-new email & taxRegisterNo)
      validDealerPayload({
        email: 'second.dealer@example.test',
        username: 'second_dealer',
        taxRegisterNo: 'TR-2026-999',
      }),
      // Duplicate taxRegisterNo (brand-new email & commercialRegisterNo)
      validDealerPayload({
        email: 'third.dealer@example.test',
        username: 'third_dealer',
        commercialRegisterNo: 'CR-2026-999',
      }),
    ];

    for (const payload of conflictPayloads) {
      const res = await request(app).post('/api/auth/register').send(payload);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: 'Unable to complete registration with the provided details',
      });
    }

    const counts = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS users,
        (SELECT COUNT(*)::int FROM bidder) AS bidders,
        (SELECT COUNT(*)::int FROM individual_bidder) AS individuals,
        (SELECT COUNT(*)::int FROM dealer_bidder) AS dealers,
        (SELECT COUNT(*)::int FROM user_sessions) AS sessions
    `);
    expect(counts.rows[0]).toEqual({
      users: 2,
      bidders: 2,
      individuals: 1,
      dealers: 1,
      sessions: 2,
    });
  });

  it('supports case-insensitive login, preserves password whitespace, and hides unknown emails', async () => {
    const spacedPassword = '  My Untrimmed Passphrase 2026  ';
    const regRes = await request(app)
      .post('/api/auth/register')
      .send(validIndividualPayload({ password: spacedPassword }));
    expect(regRes.status).toBe(201);
    const userId = regRes.body.user.userId;

    // Trimmed password must fail
    const trimmedFail = await request(app).post('/api/auth/login').send({
      email: 'ahmed.bidder@example.test',
      password: spacedPassword.trim(),
    });
    expect(trimmedFail.status).toBe(401);
    expect(trimmedFail.body).toEqual({ error: 'Invalid email or password' });

    // Unknown email returns the exact same 401
    const unknownFail = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.test',
      password: spacedPassword,
    });
    expect(unknownFail.status).toBe(401);
    expect(unknownFail.body).toEqual({ error: 'Invalid email or password' });
    expect(unknownFail.headers['set-cookie']).toBeUndefined();

    // Case-insensitive email with exact password succeeds
    const loginRes = await request(app).post('/api/auth/login').send({
      email: '  AHMED.BIDDER@example.test  ',
      password: spacedPassword,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers['cache-control']).toBe('no-store');
    expect(loginRes.body.user.userId).toBe(userId);
    expect(loginRes.body.csrfToken).toEqual(expect.any(String));
    expect(extractCookiePair(loginRes.headers['set-cookie'])).toBeTruthy();
  });

  it('prevents account-status enumeration on SUSPENDED and BANNED accounts during login', async () => {
    const password = 'Strong Unique Passphrase 2026!';
    const regRes = await request(app)
      .post('/api/auth/register')
      .send(validIndividualPayload({ password }));
    expect(regRes.status).toBe(201);
    const userId = regRes.body.user.userId;

    // Wrong password STILL returns 401; only correct password returns neutral 403
    for (const status of ['SUSPENDED', 'BANNED']) {
      await pool.query(
        `UPDATE users SET account_status = $1 WHERE user_id = $2`,
        [status, userId],
      );

      const sessionsBefore = await pool.query(
        `SELECT COUNT(*)::int AS c FROM user_sessions WHERE user_id = $1`,
        [userId],
      );

      const wrongPassRes = await request(app).post('/api/auth/login').send({
        email: 'ahmed.bidder@example.test',
        password: 'wrong-password-attempt',
      });
      expect(wrongPassRes.status).toBe(401);
      expect(wrongPassRes.body).toEqual({ error: 'Invalid email or password' });

      const rightPassRes = await request(app).post('/api/auth/login').send({
        email: 'ahmed.bidder@example.test',
        password,
      });
      expect(rightPassRes.status).toBe(403);
      expect(rightPassRes.body).toEqual({
        error: 'Account is not active. Please contact support.',
      });
      expect(rightPassRes.headers['set-cookie']).toBeUndefined();

      const sessionsAfter = await pool.query(
        `SELECT COUNT(*)::int AS c FROM user_sessions WHERE user_id = $1`,
        [userId],
      );
      expect(sessionsAfter.rows[0].c).toBe(sessionsBefore.rows[0].c);
    }
  });

  it('lets DEFAULTED accounts log in with a read-only session that works with GET /api/auth/me', async () => {
    const password = 'Strong Unique Passphrase 2026!';
    const regRes = await request(app)
      .post('/api/auth/register')
      .send(validIndividualPayload({ password }));
    expect(regRes.status).toBe(201);
    const userId = regRes.body.user.userId;

    await pool.query(
      `UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1`,
      [userId],
    );

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'ahmed.bidder@example.test',
      password,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user).toMatchObject({
      userId,
      accountStatus: 'DEFAULTED',
    });
    expect(loginRes.body.csrfToken).toEqual(expect.any(String));
    const cookie = extractCookiePair(loginRes.headers['set-cookie']);
    expect(cookie).toBeTruthy();

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [cookie]);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.accountStatus).toBe('DEFAULTED');
  });

  it('sets __Host-sid and Secure cookie flags in production mode and enforces origin/JSON guard', async () => {
    const prodApp = createApp({
      config: {
        ...env,
        nodeEnv: 'production',
        corsOrigins: ['https://auctions.gov.eg'],
      },
    });

    const badOriginRes = await request(prodApp)
      .post('/api/auth/register')
      .set('Origin', 'https://evil.example')
      .send(validIndividualPayload());
    expect(badOriginRes.status).toBe(403);

    const formRes = await request(prodApp)
      .post('/api/auth/login')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('email=a@b.com&password=123');
    expect(formRes.status).toBe(415);

    const regRes = await request(prodApp)
      .post('/api/auth/register')
      .set('Origin', 'https://auctions.gov.eg')
      .send(validIndividualPayload());
    expect(regRes.status).toBe(201);

    const prodCookie = regRes.headers['set-cookie']?.[0] || '';
    expect(prodCookie).toMatch(/^__Host-sid=[^;]+\.[^;]+/);
    expect(prodCookie).toContain('HttpOnly');
    expect(prodCookie).toContain('Secure');
    expect(prodCookie).toContain('SameSite=Lax');
    expect(prodCookie).toContain('Path=/');
    expect(prodCookie).not.toContain('Domain=');
    expect(prodCookie).not.toContain('Max-Age=');
    expect(prodCookie).not.toContain('Expires=');
  });
});
