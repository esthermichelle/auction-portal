import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

import { resetDatabase } from '../helpers/db.js';

import {
  createSeller,
  createAdmin,
  createBidder,
} from '../helpers/factories.js';

import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';

import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';

import {
  cancelAuctionSession,
  openDueSessions,
} from '../../src/modules/sessions/sessions.service.js';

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

async function createAuth(userId) {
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

function post(path, auth) {
  return request(app)
    .post(path)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

async function createTestSession(sellerId, status = 'DRAFT', startOffset = 1) {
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
       NOW() + ($3::int * INTERVAL '1 hour'),
       NOW() + INTERVAL '1 day',
       5000,
       'SINGLE_VEHICLES',
       $1,
       $2
     )
     RETURNING session_id`,
    [status, sellerId, startOffset],
  );

  return result.rows[0].session_id;
}

async function createTestLot(status = 'AVAILABLE') {
  const result = await pool.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ('SINGLE', $1)
     RETURNING lot_id`,
    [status],
  );

  return result.rows[0].lot_id;
}

async function createListingFixture(
  sessionId,
  listingStatus = 'SCHEDULED',
  lotStatus = 'LISTED',
) {
  const lotId = await createTestLot(lotStatus);

  const result = await pool.query(
    `INSERT INTO auction_listing (
       starting_price,
       min_bid_increment,
       lot_id,
       session_id,
       listing_status
     )
     VALUES (100000, 1000, $1, $2, $3)
     RETURNING listing_id`,
    [lotId, sessionId, listingStatus],
  );

  return {
    lotId,
    listingId: result.rows[0].listing_id,
  };
}

function addListing(sessionId, auth, lotId) {
  return post(`/api/sessions/${sessionId}/listings`, auth).send({
    lotId: String(lotId),
    startingPrice: '100000.00',
    minBidIncrement: '1000.00',
  });
}

async function createFreshSession(auth) {
  const response = await post('/api/sessions', auth)
    .send({
      startTime: new Date(Date.now() + 3600000).toISOString(),
      endTime: new Date(Date.now() + 86400000).toISOString(),
      depositAmount: '5000.00',
      sessionType: 'SINGLE_VEHICLES',
    })
    .expect(201);

  return response.body.sessionId;
}

async function getSessionStatus(sessionId) {
  const result = await pool.query(
    `SELECT session_status
     FROM auction_session
     WHERE session_id = $1`,
    [sessionId],
  );

  return result.rows[0].session_status;
}

async function getSessionLogs(sessionId) {
  const result = await pool.query(
    `SELECT
       a.actor_type,
       a.admin_id,
       a.action_type,
       a.action_description,
       s.previous_session_status,
       s.new_session_status
     FROM session_log s
     JOIN audit_log a ON a.log_id = s.log_id
     WHERE s.session_id = $1
     ORDER BY a.log_id`,
    [sessionId],
  );

  return result.rows;
}

// ==========================================
// PART 1: Submission and approval
// 6 tests
// ==========================================

describe('Session submission and approval', () => {
  let seller;
  let admin;
  let sellerAuth;
  let adminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();

    sellerAuth = await createAuth(seller.userId);
    adminAuth = await createAuth(admin.userId);
  });

  it('submits and approves a session with an audit log', async () => {
    const sessionId = await createFreshSession(sellerAuth);
    const lotId = await createTestLot();

    await addListing(sessionId, sellerAuth, lotId).expect(201);

    // Draft must not be visible publicly.
    await request(app).get(`/api/sessions/${sessionId}`).expect(404);

    const submitted = await post(
      `/api/sessions/${sessionId}/submit`,
      sellerAuth,
    ).expect(200);

    expect(submitted.body.sessionStatus).toBe('PENDING_APPROVAL');

    // Pending sessions must remain private.
    await request(app).get(`/api/sessions/${sessionId}`).expect(404);

    // Seller cannot change listings after submission.
    const anotherLot = await createTestLot();

    await addListing(sessionId, sellerAuth, anotherLot).expect(409);

    const approved = await post(
      `/api/sessions/${sessionId}/approve`,
      adminAuth,
    ).expect(200);

    expect(approved.body.sessionStatus).toBe('SCHEDULED');

    // Published sessions must be visible to guests.
    await request(app).get(`/api/sessions/${sessionId}`).expect(200);

    // Approved contents cannot be changed by the seller.
    await addListing(sessionId, sellerAuth, anotherLot).expect(409);

    const logs = await getSessionLogs(sessionId);

    expect(logs).toHaveLength(1);

    expect(logs[0]).toMatchObject({
      actor_type: 'ADMIN',
      admin_id: admin.userId,
      action_type: 'APPROVE_SESSION',
      previous_session_status: 'PENDING_APPROVAL',
      new_session_status: 'SCHEDULED',
    });
  });

  it('rejects submission of an empty session', async () => {
    const sessionId = await createFreshSession(sellerAuth);

    await post(`/api/sessions/${sessionId}/submit`, sellerAuth).expect(409);

    expect(await getSessionStatus(sessionId)).toBe('DRAFT');
  });

  it('rejects submission by another seller', async () => {
    const otherSeller = await createSeller();

    const sessionId = await createTestSession(otherSeller.userId);

    await createListingFixture(sessionId);

    await post(`/api/sessions/${sessionId}/submit`, sellerAuth).expect(403);
  });

  it('prevents sellers from approving sessions', async () => {
    const sessionId = await createTestSession(
      seller.userId,
      'PENDING_APPROVAL',
    );

    await createListingFixture(sessionId);

    await post(`/api/sessions/${sessionId}/approve`, sellerAuth).expect(403);
  });

  it('prevents admins from submitting seller sessions', async () => {
    const sessionId = await createTestSession(seller.userId);

    await createListingFixture(sessionId);

    await post(`/api/sessions/${sessionId}/submit`, adminAuth).expect(403);
  });

  it('rejects approval of an unsubmitted draft', async () => {
    const sessionId = await createTestSession(seller.userId, 'DRAFT');

    await createListingFixture(sessionId);

    await post(`/api/sessions/${sessionId}/approve`, adminAuth).expect(409);

    expect(await getSessionStatus(sessionId)).toBe('DRAFT');

    expect(await getSessionLogs(sessionId)).toEqual([]);
  });
});

// ==========================================
// PART 2: Cancellation and refund eligibility
// 8 tests
// ==========================================

describe('Admin cancellation and refund eligibility', () => {
  let seller;
  let admin;
  let sellerAuth;
  let adminAuth;

  beforeEach(async () => {
    seller = await createSeller();
    admin = await createAdmin();

    sellerAuth = await createAuth(seller.userId);
    adminAuth = await createAuth(admin.userId);
  });

  it.each(['SCHEDULED', 'LIVE', 'SUSPENDED'])(
    'cancels a %s session and releases its lots',
    async (status) => {
      const sessionId = await createTestSession(
        seller.userId,
        status,
        status === 'SCHEDULED' ? 1 : -1,
      );

      const { lotId, listingId } = await createListingFixture(
        sessionId,
        status === 'SCHEDULED' ? 'SCHEDULED' : 'LIVE',
      );

      const response = await post(
        `/api/sessions/${sessionId}/cancel`,
        adminAuth,
      )
        .send({ reason: 'Administrative cancellation' })
        .expect(200);

      expect(response.body.sessionStatus).toBe('CANCELLED');

      const listing = await pool.query(
        `SELECT listing_status
         FROM auction_listing
         WHERE listing_id = $1`,
        [listingId],
      );

      expect(listing.rows[0].listing_status).toBe('CANCELLED');

      const lot = await pool.query(
        `SELECT lot_status
         FROM lot
         WHERE lot_id = $1`,
        [lotId],
      );

      expect(lot.rows[0].lot_status).toBe('AVAILABLE');

      const logs = await getSessionLogs(sessionId);

      expect(logs).toHaveLength(1);

      expect(logs[0]).toMatchObject({
        actor_type: 'ADMIN',
        admin_id: admin.userId,
        action_type: 'CANCEL_SESSION',
        action_description: 'Administrative cancellation',
        previous_session_status: status,
        new_session_status: 'CANCELLED',
      });

      await request(app).get(`/api/sessions/${sessionId}`).expect(200);
    },
  );

  it('rejects cancellation by the seller', async () => {
    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');

    await post(`/api/sessions/${sessionId}/cancel`, sellerAuth)
      .send({ reason: 'Administrative cancellation' })
      .expect(403);

    expect(await getSessionStatus(sessionId)).toBe('SCHEDULED');
  });

  it('rejects cancellation of draft sessions', async () => {
    const sessionId = await createTestSession(seller.userId, 'DRAFT');

    await post(`/api/sessions/${sessionId}/cancel`, adminAuth)
      .send({ reason: 'Administrative cancellation' })
      .expect(409);

    expect(await getSessionStatus(sessionId)).toBe('DRAFT');
  });

  it('makes held deposits eligible for refund', async () => {
    const bidder = await createBidder();

    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');

    await createListingFixture(sessionId);

    await pool.query(
      `INSERT INTO participates_in (
         bidder_id,
         session_id,
         refund_status
       )
       VALUES ($1, $2, 'HELD')`,
      [bidder.userId, sessionId],
    );

    await pool.query(
      `INSERT INTO payment (
         payment_type,
         payment_status,
         amount,
         bidder_id,
         session_id,
         payment_date
       )
       VALUES (
         'DEPOSIT',
         'PAID',
         5000,
         $1,
         $2,
         NOW()
       )`,
      [bidder.userId, sessionId],
    );

    await post(`/api/sessions/${sessionId}/cancel`, adminAuth)
      .send({ reason: 'Administrative cancellation' })
      .expect(200);

    const participation = await pool.query(
      `SELECT refund_status
       FROM participates_in
       WHERE session_id = $1
       AND bidder_id = $2`,
      [sessionId, bidder.userId],
    );

    expect(participation.rows[0].refund_status).toBe('ELIGIBLE');

    // Preserve the original payment.
    const payment = await pool.query(
      `SELECT payment_status, amount
       FROM payment
       WHERE session_id = $1
       AND bidder_id = $2`,
      [sessionId, bidder.userId],
    );

    expect(payment.rows[0].payment_status).toBe('PAID');
    expect(payment.rows[0].amount).toBe('5000.00');
  });

  it('protects inconsistent held deposits', async () => {
    const bidder = await createBidder();

    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');

    // Participation exists without a paid deposit.
    await pool.query(
      `INSERT INTO participates_in (
         bidder_id,
         session_id,
         refund_status
       )
       VALUES ($1, $2, 'HELD')`,
      [bidder.userId, sessionId],
    );

    await post(`/api/sessions/${sessionId}/cancel`, adminAuth)
      .send({ reason: 'Administrative cancellation' })
      .expect(409);

    expect(await getSessionStatus(sessionId)).toBe('SCHEDULED');

    expect(await getSessionLogs(sessionId)).toEqual([]);
  });

  it('protects pending deposit payments', async () => {
    const bidder = await createBidder();

    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');

    await pool.query(
      `INSERT INTO payment (
         payment_type,
         payment_status,
         amount,
         bidder_id,
         session_id
       )
       VALUES (
         'DEPOSIT',
         'PENDING',
         5000,
         $1,
         $2
       )`,
      [bidder.userId, sessionId],
    );

    await post(`/api/sessions/${sessionId}/cancel`, adminAuth)
      .send({ reason: 'Administrative cancellation' })
      .expect(409);

    expect(await getSessionStatus(sessionId)).toBe('SCHEDULED');
  });
});

// ==========================================
// PART 3: Fresh auctions
// 4 tests
// ==========================================

describe('Fresh auctions and re-listing', () => {
  it('re-lists a cancelled lot without deleting history', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();

    const sellerAuth = await createAuth(seller.userId);
    const adminAuth = await createAuth(admin.userId);

    const oldSessionId = await createTestSession(seller.userId, 'SCHEDULED');

    const { lotId, listingId } = await createListingFixture(oldSessionId);

    await post(`/api/sessions/${oldSessionId}/cancel`, adminAuth)
      .send({ reason: 'Administrative cancellation' })
      .expect(200);

    const newSessionId = await createFreshSession(sellerAuth);

    const response = await addListing(newSessionId, sellerAuth, lotId).expect(
      201,
    );

    expect(response.body.lotId).toBe(lotId);

    expect(response.body.listingId).not.toBe(listingId);

    expect(response.body.sessionId).not.toBe(oldSessionId);

    const history = await pool.query(
      `SELECT listing_status
       FROM auction_listing
       WHERE lot_id = $1
       ORDER BY listing_id`,
      [lotId],
    );

    expect(history.rows).toEqual([
      { listing_status: 'CANCELLED' },
      { listing_status: 'SCHEDULED' },
    ]);
  });

  it.each(['UNSOLD', 'REJECTED', 'DEFAULTED'])(
    'allows re-listing after a %s listing',
    async (previousStatus) => {
      const seller = await createSeller();

      const auth = await createAuth(seller.userId);

      const oldSessionId = await createTestSession(seller.userId, 'CLOSED');

      const { lotId, listingId } = await createListingFixture(
        oldSessionId,
        previousStatus,
        'AVAILABLE',
      );

      const newSessionId = await createFreshSession(auth);

      const response = await addListing(newSessionId, auth, lotId).expect(201);

      expect(response.body.lotId).toBe(lotId);
      expect(response.body.sessionId).toBe(newSessionId);

      const history = await pool.query(
        `SELECT listing_status
         FROM auction_listing
         WHERE listing_id = $1`,
        [listingId],
      );

      expect(history.rows[0].listing_status).toBe(previousStatus);

      const lot = await pool.query(
        `SELECT lot_status
         FROM lot
         WHERE lot_id = $1`,
        [lotId],
      );

      expect(lot.rows[0].lot_status).toBe('LISTED');
    },
  );
});

// ==========================================
// PART 4: Automatic opening
// 2 tests
// ==========================================

describe('Automatic session opening', () => {
  it('opens only eligible due sessions and logs SYSTEM actions', async () => {
    const seller = await createSeller();

    const dueSessionId = await createTestSession(
      seller.userId,
      'SCHEDULED',
      -1,
    );

    const futureSessionId = await createTestSession(
      seller.userId,
      'SCHEDULED',
      1,
    );

    const draftSessionId = await createTestSession(seller.userId, 'DRAFT', -1);

    const emptySessionId = await createTestSession(
      seller.userId,
      'SCHEDULED',
      -1,
    );

    const { listingId } = await createListingFixture(dueSessionId);

    await createListingFixture(futureSessionId);
    await createListingFixture(draftSessionId);

    const openedIds = await openDueSessions();

    expect(openedIds).toEqual([dueSessionId]);

    expect(await getSessionStatus(dueSessionId)).toBe('LIVE');

    expect(await getSessionStatus(futureSessionId)).toBe('SCHEDULED');

    expect(await getSessionStatus(draftSessionId)).toBe('DRAFT');

    expect(await getSessionStatus(emptySessionId)).toBe('SCHEDULED');

    const listing = await pool.query(
      `SELECT listing_status
       FROM auction_listing
       WHERE listing_id = $1`,
      [listingId],
    );

    expect(listing.rows[0].listing_status).toBe('LIVE');

    const logs = await getSessionLogs(dueSessionId);

    expect(logs).toHaveLength(1);

    expect(logs[0]).toMatchObject({
      actor_type: 'SYSTEM',
      admin_id: null,
      action_type: 'OPEN_SESSION',
      previous_session_status: 'SCHEDULED',
      new_session_status: 'LIVE',
    });
  });

  it('prevents duplicate opening by concurrent workers', async () => {
    const seller = await createSeller();

    const sessionId = await createTestSession(seller.userId, 'SCHEDULED', -1);

    await createListingFixture(sessionId);

    const results = await Promise.all([openDueSessions(), openDueSessions()]);

    expect(results.flat()).toEqual([sessionId]);

    expect(await getSessionStatus(sessionId)).toBe('LIVE');

    const logs = await getSessionLogs(sessionId);

    expect(logs).toHaveLength(1);

    // Running the worker again must not reopen the session.
    expect(await openDueSessions()).toEqual([]);

    expect(await getSessionLogs(sessionId)).toHaveLength(1);
  });
});

describe('Cancellation validation and atomicity', () => {
  it.each([{}, { reason: '' }, { reason: '   ' }])(
    'rejects an empty cancellation reason: %j',
    async (body) => {
      const seller = await createSeller();
      const admin = await createAdmin();
      const auth = await createAuth(admin.userId);
      const sessionId = await createTestSession(seller.userId, 'SCHEDULED');
      const { lotId, listingId } = await createListingFixture(sessionId);
      await post(`/api/sessions/${sessionId}/cancel`, auth)
        .send(body)
        .expect(400);
      expect(await getSessionStatus(sessionId)).toBe('SCHEDULED');
      expect(await getSessionLogs(sessionId)).toEqual([]);
      const {
        rows: [listing],
      } = await pool.query(
        'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
        [listingId],
      );
      expect(listing.listing_status).toBe('SCHEDULED');
      const {
        rows: [lot],
      } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
        lotId,
      ]);
      expect(lot.lot_status).toBe('LISTED');
    },
  );

  it('serializes two simultaneous cancellation requests', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const auth = await createAuth(admin.userId);
    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');
    await createListingFixture(sessionId);
    const responses = await Promise.all([
      post(`/api/sessions/${sessionId}/cancel`, auth).send({
        reason: 'First request',
      }),
      post(`/api/sessions/${sessionId}/cancel`, auth).send({
        reason: 'Second request',
      }),
    ]);
    expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual(
      [200, 409],
    );
    expect(await getSessionStatus(sessionId)).toBe('CANCELLED');
    expect(await getSessionLogs(sessionId)).toHaveLength(1);
  });

  it('rolls back cancellation when the audit insert fails', async () => {
    const seller = await createSeller();
    const bidder = await createBidder();
    const sessionId = await createTestSession(seller.userId, 'SCHEDULED');
    const { lotId, listingId } = await createListingFixture(sessionId);
    await pool.query(
      'INSERT INTO participates_in (bidder_id, session_id) VALUES ($1, $2)',
      [bidder.userId, sessionId],
    );
    await pool.query(
      "INSERT INTO payment (payment_type, payment_status, amount, bidder_id, session_id) VALUES ('DEPOSIT', 'PAID', 5000, $1, $2)",
      [bidder.userId, sessionId],
    );
    // A nonexistent admin causes the audit foreign key to fail inside the transaction.
    const {
      rows: [missing],
    } = await pool.query(
      'SELECT NOT EXISTS (SELECT 1 FROM admin WHERE user_id = $1) AS missing',
      ['9223372036854775807'],
    );
    expect(missing.missing).toBe(true);
    await expect(
      cancelAuctionSession('9223372036854775807', sessionId, 'Rollback test'),
    ).rejects.toMatchObject({ code: '23503' });
    expect(await getSessionStatus(sessionId)).toBe('SCHEDULED');
    expect(await getSessionLogs(sessionId)).toEqual([]);
    const {
      rows: [listing],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listingId],
    );
    expect(listing.listing_status).toBe('SCHEDULED');
    const {
      rows: [lot],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lotId,
    ]);
    expect(lot.lot_status).toBe('LISTED');
    const {
      rows: [participation],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE session_id = $1 AND bidder_id = $2',
      [sessionId, bidder.userId],
    );
    expect(participation.refund_status).toBe('HELD');
  });

  it('rejects cancellation of a session with a listing in settlement', async () => {
    const seller = await createSeller();
    const admin = await createAdmin();
    const auth = await createAuth(admin.userId);
    const sessionId = await createTestSession(seller.userId, 'LIVE');
    await createListingFixture(sessionId, 'AWAITING_DOWN_PAYMENT');
    await post(`/api/sessions/${sessionId}/cancel`, auth)
      .send({ reason: 'Invalid state' })
      .expect(409);
    expect(await getSessionStatus(sessionId)).toBe('LIVE');
    expect(await getSessionLogs(sessionId)).toEqual([]);
  });
});
