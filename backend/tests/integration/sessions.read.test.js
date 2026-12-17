import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

import { resetDatabase } from '../helpers/db.js';

import {
  createSeller,
  createBidder,
  createAdmin,
} from '../helpers/factories.js';

import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';

import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

// ==========================================
// Helper functions
// ==========================================

async function createAuthCredentials(userId) {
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

async function createAuthCookie(userId) {
  const { cookie } = await createAuthCredentials(userId);
  return cookie;
}

async function createTestSession(sellerId, status = 'DRAFT') {
  const result = await pool.query(
    `INSERT INTO auction_session (
       start_time,
       end_time,
       deposit_amount,
       session_type,
       session_status,
       seller_id
     )
     VALUES (
       NOW() + INTERVAL '1 hour',
       NOW() + INTERVAL '1 day',
       5000,
       'SINGLE_VEHICLES',
       $1,
       $2
     )
     RETURNING session_id`,
    [status, sellerId],
  );

  return result.rows[0].session_id;
}

async function createTestListing(sessionId, status = 'SCHEDULED') {
  const lotResult = await pool.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ('SINGLE', 'LISTED')
     RETURNING lot_id`,
  );

  const lotId = lotResult.rows[0].lot_id;

  const listingResult = await pool.query(
    `INSERT INTO auction_listing (
       starting_price,
       min_bid_increment,
       lot_id,
       session_id,
       listing_status
     )
     VALUES (100000, 1000, $1, $2, $3)
     RETURNING listing_id`,
    [lotId, sessionId, status],
  );

  return listingResult.rows[0].listing_id;
}

function managementRequest(cookie, path = '/api/sessions/manage') {
  return request(app).get(path).set('Cookie', cookie);
}

// ==========================================
// PART 1: Public sessions
// 5 tests
// ==========================================

describe('Public auction sessions', () => {
  it('allows guests to browse published sessions', async () => {
    const seller = await createSeller();

    const scheduledId = await createTestSession(seller.userId, 'SCHEDULED');

    const liveId = await createTestSession(seller.userId, 'LIVE');

    await createTestSession(seller.userId, 'DRAFT');
    await createTestSession(seller.userId, 'PENDING_APPROVAL');
    const cancelledId = await createTestSession(seller.userId, 'CANCELLED');
    const suspendedId = await createTestSession(seller.userId, 'SUSPENDED');
    const closedId = await createTestSession(seller.userId, 'CLOSED');

    const response = await request(app).get('/api/sessions').expect(200);

    const ids = response.body.data.map((session) => session.sessionId);

    expect(ids).toHaveLength(5);
    expect(response.body.pagination.totalItems).toBe(5);
    expect(ids).toContain(cancelledId);
    expect(ids).toContain(suspendedId);
    expect(ids).toContain(closedId);
    expect(ids).toContain(scheduledId);
    expect(ids).toContain(liveId);
  });

  it('allows guests to read published session details', async () => {
    const seller = await createSeller();

    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');

    const listingId = await createTestListing(sessionId);

    const cancelledListingId = await createTestListing(sessionId, 'CANCELLED');

    const response = await request(app)
      .get(`/api/sessions/${sessionId}`)
      .expect(200);

    expect(response.body.sessionId).toBe(sessionId);
    expect(response.body.listings).toHaveLength(2);
    expect(response.body.listings[1]).toMatchObject({
      listingId: cancelledListingId,
      listingStatus: 'CANCELLED',
    });

    const listing = response.body.listings[0];

    expect(listing.listingId).toBe(listingId);
    expect(listing.startingPrice).toBe('100000.00');
    expect(listing.minBidIncrement).toBe('1000.00');
  });

  it('hides draft sessions from the public', async () => {
    const seller = await createSeller();

    const sessionId = await createTestSession(seller.userId, 'DRAFT');

    await request(app).get(`/api/sessions/${sessionId}`).expect(404);
  });

  it('returns 404 for a missing session', async () => {
    await request(app).get('/api/sessions/999999').expect(404);
  });

  it('rejects invalid session IDs', async () => {
    await request(app).get('/api/sessions/abc').expect(400);
  });
});

// ==========================================
// PART 2: Session management
// 5 tests
// ==========================================

describe('Auction session management', () => {
  it('allows sellers to read only their own managed sessions', async () => {
    const seller = await createSeller();
    const otherSeller = await createSeller();

    const ownSessionId = await createTestSession(seller.userId, 'DRAFT');

    await createTestSession(otherSeller.userId, 'DRAFT');

    const cookie = await createAuthCookie(seller.userId);

    const response = await managementRequest(cookie).expect(200);

    expect(response.body.data.length).toBe(1);
    expect(response.body.data[0].sessionId).toBe(ownSessionId);
    expect(response.body.data[0].listings).toEqual([]);
  });

  it('allows sellers to read their own private session details', async () => {
    const seller = await createSeller();
    const otherSeller = await createSeller();

    const ownSessionId = await createTestSession(seller.userId);

    const otherSessionId = await createTestSession(otherSeller.userId);

    const cookie = await createAuthCookie(seller.userId);

    await managementRequest(
      cookie,
      `/api/sessions/manage/${ownSessionId}`,
    ).expect(200);

    await managementRequest(
      cookie,
      `/api/sessions/manage/${otherSessionId}`,
    ).expect(404);
  });

  it('allows admins to read all managed sessions', async () => {
    const seller = await createSeller();
    const otherSeller = await createSeller();
    const admin = await createAdmin();

    await createTestSession(seller.userId, 'DRAFT');

    await createTestSession(otherSeller.userId, 'CANCELLED');

    const cookie = await createAuthCookie(admin.userId);

    const response = await managementRequest(cookie).expect(200);

    expect(response.body.data.length).toBe(2);
  });

  it('rejects bidders from management routes', async () => {
    const bidder = await createBidder();

    const cookie = await createAuthCookie(bidder.userId);

    await managementRequest(cookie).expect(403);
  });

  it('requires authentication for management routes', async () => {
    await request(app).get('/api/sessions/manage').expect(401);

    await request(app).get('/api/sessions/manage/1').expect(401);
  });
});

describe('Session pagination and visibility', () => {
  it('paginates public sessions with stable ordering and correct totals', async () => {
    const seller = await createSeller();
    const ids = [];
    for (const status of ['SCHEDULED', 'LIVE', 'CLOSED']) {
      ids.push(await createTestSession(seller.userId, status));
    }
    await createTestSession(seller.userId, 'DRAFT');
    // Equal start times exercise the session_id tie-breaker.
    await pool.query(
      "UPDATE auction_session SET start_time = NOW() + INTERVAL '1 hour' WHERE seller_id = $1",
      [seller.userId],
    );
    const first = await request(app)
      .get('/api/sessions?page=1&limit=2')
      .expect(200);
    expect(first.body.data.map(({ sessionId }) => sessionId)).toEqual(
      ids.slice(0, 2),
    );
    expect(first.body.pagination).toEqual({
      page: 1,
      limit: 2,
      totalItems: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });
    const second = await request(app)
      .get('/api/sessions?page=2&limit=2')
      .expect(200);
    expect(second.body.data.map(({ sessionId }) => sessionId)).toEqual(
      ids.slice(2),
    );
    expect(second.body.pagination).toMatchObject({
      totalItems: 3,
      hasNextPage: false,
      hasPrevPage: true,
    });
    const empty = await request(app)
      .get('/api/sessions?page=3&limit=2')
      .expect(200);
    expect(empty.body.data).toEqual([]);
    expect(empty.body.pagination).toMatchObject({
      totalItems: 3,
      totalPages: 2,
    });
  });

  it('returns consistent metadata when no public sessions exist', async () => {
    const response = await request(app).get('/api/sessions').expect(200);
    expect(response.body).toEqual({
      data: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      },
    });
  });

  it.each(['page=0', 'limit=101', 'page=1.5', 'page=9007199254740992'])(
    'rejects invalid pagination: %s',
    async (query) => {
      await request(app).get(`/api/sessions?${query}`).expect(400);
    },
  );

  it('counts only the requesting seller sessions in management pagination', async () => {
    const seller = await createSeller();
    const other = await createSeller();
    const ownId = await createTestSession(seller.userId, 'DRAFT');
    await createTestSession(other.userId, 'LIVE');
    const cookie = await createAuthCookie(seller.userId);
    const response = await managementRequest(
      cookie,
      '/api/sessions/manage?limit=1',
    ).expect(200);
    expect(response.body.data.map(({ sessionId }) => sessionId)).toEqual([
      ownId,
    ]);
    expect(response.body.pagination.totalItems).toBe(1);
  });

  it.each(['SUSPENDED', 'CLOSED', 'CANCELLED'])(
    'shows public details for a %s session',
    async (status) => {
      const seller = await createSeller();
      const id = await createTestSession(seller.userId, status);
      const response = await request(app)
        .get(`/api/sessions/${id}`)
        .expect(200);
      expect(response.body.sessionStatus).toBe(status);
    },
  );

  it('hides pending approval details from guests', async () => {
    const seller = await createSeller();
    const id = await createTestSession(seller.userId, 'PENDING_APPROVAL');
    await request(app).get(`/api/sessions/${id}`).expect(404);
  });
});

describe('Managed session returnReason', () => {
  it('returns null returnReason on a never-returned DRAFT session', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const sessionId = await createTestSession(seller.userId, 'DRAFT');

    const sellerCookie = await createAuthCookie(seller.userId);
    const adminCookie = await createAuthCookie(admin.userId);

    const sellerRes = await managementRequest(
      sellerCookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(sellerRes.body.returnReason).toBeNull();

    const adminRes = await managementRequest(
      adminCookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(adminRes.body.returnReason).toBeNull();
  });

  it('returns the latest Admin return reason across multiple return cycles', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const sessionId = await createTestSession(seller.userId, 'DRAFT');
    await createTestListing(sessionId, 'SCHEDULED');

    const sellerAuth = await createAuthCredentials(seller.userId);
    const adminAuth = await createAuthCredentials(admin.userId);

    // First submit -> return cycle
    await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Cookie', sellerAuth.cookie)
      .set('X-CSRF-Token', sellerAuth.csrfToken)
      .expect(200);

    await request(app)
      .post(`/api/sessions/${sessionId}/return`)
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({ reason: 'Missing inspection photos' })
      .expect(200);

    const firstDraftRes = await managementRequest(
      sellerAuth.cookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(firstDraftRes.body.returnReason).toBe('Missing inspection photos');

    // Second submit -> return cycle
    await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Cookie', sellerAuth.cookie)
      .set('X-CSRF-Token', sellerAuth.csrfToken)
      .expect(200);

    await request(app)
      .post(`/api/sessions/${sessionId}/return`)
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({ reason: 'Revise starting prices before publication' })
      .expect(200);

    const secondSellerRes = await managementRequest(
      sellerAuth.cookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(secondSellerRes.body.returnReason).toBe(
      'Revise starting prices before publication',
    );

    const secondAdminRes = await managementRequest(
      adminAuth.cookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(secondAdminRes.body.returnReason).toBe(
      'Revise starting prices before publication',
    );
  });

  it('omits returnReason on non-DRAFT managed sessions and never exposes it publicly', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const sessionId = await createTestSession(seller.userId, 'DRAFT');
    await createTestListing(sessionId, 'SCHEDULED');

    const sellerAuth = await createAuthCredentials(seller.userId);
    const adminAuth = await createAuthCredentials(admin.userId);

    // Return once so an audit row exists, then resubmit and approve.
    await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Cookie', sellerAuth.cookie)
      .set('X-CSRF-Token', sellerAuth.csrfToken)
      .expect(200);

    await request(app)
      .post(`/api/sessions/${sessionId}/return`)
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({ reason: 'Internal review note' })
      .expect(200);

    await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Cookie', sellerAuth.cookie)
      .set('X-CSRF-Token', sellerAuth.csrfToken)
      .expect(200);

    const pendingRes = await managementRequest(
      sellerAuth.cookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(pendingRes.body.sessionStatus).toBe('PENDING_APPROVAL');
    expect(pendingRes.body).not.toHaveProperty('returnReason');

    await request(app)
      .post(`/api/sessions/${sessionId}/approve`)
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .expect(200);

    const scheduledManagedRes = await managementRequest(
      adminAuth.cookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(scheduledManagedRes.body.sessionStatus).toBe('SCHEDULED');
    expect(scheduledManagedRes.body).not.toHaveProperty('returnReason');

    const publicRes = await request(app)
      .get(`/api/sessions/${sessionId}`)
      .expect(200);
    expect(publicRes.body).not.toHaveProperty('returnReason');
  });

  it.each(['LIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED'])(
    'omits returnReason on managed %s sessions',
    async (status) => {
      const seller = await createSeller();
      const sessionId = await createTestSession(seller.userId, status);
      const sellerCookie = await createAuthCookie(seller.userId);

      const res = await managementRequest(
        sellerCookie,
        `/api/sessions/manage/${sessionId}`,
      ).expect(200);
      expect(res.body.sessionStatus).toBe(status);
      expect(res.body).not.toHaveProperty('returnReason');
    },
  );
});

describe('Managed vs public listing settlement fields', () => {
  it('exposes settlement fields on Seller and Admin management views without leaking winner identity publicly', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const winner = await createBidder();
    const sessionId = await createTestSession(seller.userId, 'CLOSED');
    const listingId = await createTestListing(sessionId, 'PENDING_APPROVAL');

    await pool.query(
      `UPDATE auction_listing
       SET winner_bidder_id = $2,
           winning_price = '125000.00',
           win_date = '2026-12-01T12:00:00.000Z',
           approval_status = 'PENDING'
       WHERE listing_id = $1`,
      [listingId, winner.userId],
    );

    const sellerCookie = await createAuthCookie(seller.userId);
    const adminCookie = await createAuthCookie(admin.userId);

    const sellerRes = await managementRequest(
      sellerCookie,
      `/api/sessions/manage/${sessionId}`,
    ).expect(200);
    expect(sellerRes.body.listings[0]).toMatchObject({
      listingId,
      listingStatus: 'PENDING_APPROVAL',
      winnerBidderId: winner.userId,
      winningPrice: '125000.00',
      winDate: '2026-12-01T12:00:00.000Z',
      approvalStatus: 'PENDING',
      approvalDate: null,
    });

    const adminListRes = await managementRequest(adminCookie).expect(200);
    expect(adminListRes.body.data[0].listings[0]).toMatchObject({
      listingId,
      winnerBidderId: winner.userId,
      winningPrice: '125000.00',
      approvalStatus: 'PENDING',
    });

    const publicDetailRes = await request(app)
      .get(`/api/sessions/${sessionId}`)
      .expect(200);
    expect(publicDetailRes.body.listings[0]).toMatchObject({
      listingId,
      listingStatus: 'PENDING_APPROVAL',
      winningPrice: '125000.00',
      winDate: '2026-12-01T12:00:00.000Z',
      approvalStatus: 'PENDING',
    });
    expect(publicDetailRes.body.listings[0]).not.toHaveProperty(
      'winnerBidderId',
    );
    expect(publicDetailRes.body.listings[0]).not.toHaveProperty(
      'approvedBySellerId',
    );
    expect(publicDetailRes.body.listings[0]).not.toHaveProperty('approvalDate');

    const publicListRes = await request(app).get('/api/sessions').expect(200);
    expect(publicListRes.body.data[0].listings[0]).toMatchObject({
      listingId,
      winningPrice: '125000.00',
      winDate: '2026-12-01T12:00:00.000Z',
      approvalStatus: 'PENDING',
    });
    expect(publicListRes.body.data[0].listings[0]).not.toHaveProperty(
      'winnerBidderId',
    );
  });
});
