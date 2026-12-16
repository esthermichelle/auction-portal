import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

import { resetDatabase } from '../helpers/db.js';

import {
  createBidder,
  createSeller,
  createAdmin,
  createSession,
} from '../helpers/factories.js';

import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';

import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';

let app;

beforeEach(async () => {
  await resetDatabase();

  app = createApp();
});

afterAll(async () => {
  await pool.end();
});

// Create an upcoming auction
async function createValidSession(overrides = {}) {
  return createSession({
    startTime: new Date(Date.now() + 3600000).toISOString(),
    endTime: new Date(Date.now() + 86400000).toISOString(),
    sessionStatus: 'SCHEDULED',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
    ...overrides,
  });
}

// Create an authenticated user session
async function createAuthenticatedSession(userId) {
  const tokens = generateSessionTokens();

  await createAuthSession({
    sessionId: tokens.sessionId,
    secretHash: tokens.secretHash,
    csrfToken: tokens.csrfToken,
    userId,
    absoluteTimeoutHours: 8,
  });

  return {
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

// Send a registration request
function register(sessionId, auth) {
  return request(app)
    .post(`/api/sessions/${sessionId}/register`)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

describe('Registration API', () => {
  // Test 1: Unauthenticated user
  it('rejects unauthenticated requests', async () => {
    const { sessionId } = await createValidSession();

    await request(app).post(`/api/sessions/${sessionId}/register`).expect(401);
  });

  // Test 2: Seller
  it('rejects sellers', async () => {
    const { userId } = await createSeller();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);

    await register(sessionId, auth).expect(403);
  });

  // Test 3: Admin
  it('rejects admins', async () => {
    const { userId } = await createAdmin();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);

    await register(sessionId, auth).expect(403);
  });

  // Test 4: Invalid CSRF token
  it('rejects an invalid CSRF token', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);

    await request(app)
      .post(`/api/sessions/${sessionId}/register`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', 'invalid-token')
      .expect(403);
  });

  // Test 5: Invalid session ID
  it('rejects an invalid auction session ID', async () => {
    const { userId } = await createBidder();
    const auth = await createAuthenticatedSession(userId);

    await register('abc', auth).expect(400);
  });

  // Test 6: Missing auction session
  it('rejects registration for a missing session', async () => {
    const { userId } = await createBidder();
    const auth = await createAuthenticatedSession(userId);

    await register(999999, auth).expect(404);
  });

  // Test 7: Ineligible bidder
  it('rejects an ineligible bidder', async () => {
    const { userId } = await createBidder({ verificationStatus: 'PENDING' });
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);

    await register(sessionId, auth).expect(403);
  });

  // Test 8: Successful registration
  it('registers an eligible bidder successfully', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);

    const response = await register(sessionId, auth).expect(201);

    expect(response.body.registration.bidderId).toBe(userId);
    expect(response.body.registration.sessionId).toBe(sessionId);
    expect(response.body.registration.refundStatus).toBe('HELD');
    expect(response.body.payment.amount).toBe('5000.00');
    expect(response.body.payment.paymentStatus).toBe('PAID');
    expect(response.body.payment.paymentMethod).toBe('SIMULATED');
    expect(response.body.payment.transactionReference).toMatch(/^SIM-/);
  });

  // Test 9: Duplicate registration
  it('rejects duplicate registration', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);

    await register(sessionId, auth).expect(201);
    await register(sessionId, auth).expect(409);
  });
  it('blocks defaulted accounts from registering', async () => {
    const { userId } = await createBidder({ accountStatus: 'DEFAULTED' });
    const { sessionId } = await createValidSession();
    await register(sessionId, await createAuthenticatedSession(userId)).expect(403);
  });

  it('blocks dealers with expired tax cards', async () => {
    const { userId } = await createBidder({ bidderType: 'DEALER', taxCardExpiryDate: '2000-01-01' });
    const { sessionId } = await createValidSession();
    await register(sessionId, await createAuthenticatedSession(userId)).expect(403);
  });

  it('rejects IDs beyond PostgreSQL BIGINT range', async () => {
    const { userId } = await createBidder();
    await register('9223372036854775808', await createAuthenticatedSession(userId)).expect(400);
  });

  it('does not trust client-supplied payment amount or method', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);
    const response = await register(sessionId, auth).send({ amount: '1.00', paymentMethod: 'CARD', transactionReference: 'forged' }).expect(201);
    expect(response.body.payment.amount).toBe('5000.00');
    expect(response.body.payment.paymentMethod).toBe('SIMULATED');
    expect(response.body.payment.transactionReference).toMatch(/^SIM-/);
  });
});

describe('Participation read API', () => {
  it('returns own participation, payment and session data', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);
    const created = await register(sessionId, auth).expect(201);
    const response = await request(app).get(`/api/sessions/${sessionId}/participation`).set('Cookie', auth.cookie).expect(200);
    expect(response.body.registration).toEqual(created.body.registration);
    expect(response.body.payment).toEqual(created.body.payment);
    expect(response.body.session.sessionId).toBe(sessionId);
  });

  it("does not expose another bidder's participation", async () => {
    const a = await createBidder();
    const b = await createBidder();
    const { sessionId } = await createValidSession();
    await register(sessionId, await createAuthenticatedSession(a.userId)).expect(201);
    const auth = await createAuthenticatedSession(b.userId);
    await request(app).get(`/api/sessions/${sessionId}/participation`).set('Cookie', auth.cookie).expect(404);
    const list = await request(app).get('/api/users/me/participations').set('Cookie', auth.cookie).expect(200);
    expect(list.body.items).toEqual([]);
    expect(list.body.pagination.totalItems).toBe(0);
  });

  it('paginates own participation history, including empty pages', async () => {
    const { userId } = await createBidder();
    const a = await createValidSession();
    const b = await createValidSession();
    const auth = await createAuthenticatedSession(userId);
    await register(a.sessionId, auth).expect(201);
    await register(b.sessionId, auth).expect(201);
    const first = await request(app).get('/api/users/me/participations?page=1&limit=1').set('Cookie', auth.cookie).expect(200);
    expect(first.body.items).toHaveLength(1);
    expect(first.body.items[0].registration.sessionId).toBe(b.sessionId);
    expect(first.body.pagination).toMatchObject({ page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true });
    const empty = await request(app).get('/api/users/me/participations?page=3&limit=1').set('Cookie', auth.cookie).expect(200);
    expect(empty.body.items).toEqual([]);
    expect(empty.body.pagination.totalItems).toBe(2);
  });

  it('allows a defaulted bidder to read existing participation history', async () => {
    const { userId } = await createBidder();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);
    await register(sessionId, auth).expect(201);
    await pool.query("UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1", [userId]);
    await request(app).get(`/api/sessions/${sessionId}/participation`).set('Cookie', auth.cookie).expect(200);
    await request(app).get('/api/users/me/participations').set('Cookie', auth.cookie).expect(200);
  });

  it('requires authentication for both read endpoints', async () => {
    const { sessionId } = await createValidSession();
    await request(app).get(`/api/sessions/${sessionId}/participation`).expect(401);
    await request(app).get('/api/users/me/participations').expect(401);
  });

  it('rejects sellers from both read endpoints', async () => {
    const { userId } = await createSeller();
    const { sessionId } = await createValidSession();
    const auth = await createAuthenticatedSession(userId);
    await request(app).get(`/api/sessions/${sessionId}/participation`).set('Cookie', auth.cookie).expect(403);
    await request(app).get('/api/users/me/participations').set('Cookie', auth.cookie).expect(403);
  });

  it('validates pagination', async () => {
    const { userId } = await createBidder();
    const auth = await createAuthenticatedSession(userId);
    await request(app).get('/api/users/me/participations?limit=101').set('Cookie', auth.cookie).expect(400);
  });
});
