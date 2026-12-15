import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

import { resetDatabase } from '../helpers/db.js';
import { createSeller, createBidder } from '../helpers/factories.js';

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

// Generate valid auction session data
function validSessionData() {
  return {
    startTime: new Date(Date.now() + 3600000).toISOString(),
    endTime: new Date(Date.now() + 86400000).toISOString(),
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
  };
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

// Send a create-session request
function createSessionRequest(auth, data) {
  return request(app)
    .post('/api/sessions')
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken)
    .send(data);
}

// Create a test lot
async function createTestLot(status = 'AVAILABLE', lotType = 'SINGLE') {
  const result = await pool.query(
    `INSERT INTO lot (lot_type, lot_status)
     VALUES ($2, $1)
     RETURNING lot_id`,
    [status, lotType],
  );

  return result.rows[0].lot_id;
}

// Create an auction session for testing
async function createTestSession(auth) {
  const response = await createSessionRequest(auth, validSessionData()).expect(
    201,
  );

  return response.body.sessionId;
}

// Generate valid listing data
function validListingData(lotId) {
  return {
    lotId: String(lotId),
    startingPrice: '100000.00',
    minBidIncrement: '1000.00',
  };
}

// Send an add-listing request
function addListingRequest(sessionId, auth, data) {
  return request(app)
    .post(`/api/sessions/${sessionId}/listings`)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken)
    .send(data);
}

// ==========================================
// PART 1: Auction session creation
// 8 integration tests
// ==========================================

describe('Auction session creation', () => {
  // Test 1: Successful session creation
  it('allows a seller to create a session', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);

    const response = await createSessionRequest(
      auth,
      validSessionData(),
    ).expect(201);

    expect(response.body.sellerId).toBe(String(userId));
    expect(response.body.sessionStatus).toBe('DRAFT');
    expect(response.body.depositAmount).toBe('5000.00');

    const result = await pool.query(
      `SELECT *
       FROM auction_session
       WHERE session_id = $1`,
      [response.body.sessionId],
    );

    expect(result.rows.length).toBe(1);
    expect(result.rows[0].seller_id).toBe(String(userId));
  });

  // Test 2: Unauthenticated request
  it('rejects unauthenticated requests', async () => {
    await request(app)
      .post('/api/sessions')
      .send(validSessionData())
      .expect(401);
  });

  // Test 3: Bidder is not allowed
  it('rejects session creation by bidders', async () => {
    const { userId } = await createBidder();
    const auth = await createAuthenticatedSession(userId);

    await createSessionRequest(auth, validSessionData()).expect(403);
  });

  // Test 4: Invalid CSRF token
  it('rejects invalid CSRF tokens', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);

    await request(app)
      .post('/api/sessions')
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', 'invalid-token')
      .send(validSessionData())
      .expect(403);
  });

  // Test 5: Invalid time range
  it('rejects an end time before the start time', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);

    const data = validSessionData();
    data.endTime = new Date().toISOString();

    await createSessionRequest(auth, data).expect(400);
  });

  // Test 6: Invalid deposit amount
  it('rejects negative deposit amounts', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);

    const data = validSessionData();
    data.depositAmount = '-5000';

    await createSessionRequest(auth, data).expect(400);
  });

  // Test 7: Invalid date format
  it('rejects invalid date formats', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);

    const data = validSessionData();
    data.startTime = 'invalid-date';

    await createSessionRequest(auth, data).expect(400);
  });

  // Test 8: Seller identity manipulation
  it('rejects seller IDs supplied by the client', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);

    const data = validSessionData();
    data.sellerId = '999999';

    await createSessionRequest(auth, data).expect(400);
  });
});

// ==========================================
// PART 2: Auction listings
// 9 integration tests
// ==========================================

describe('Auction listings', () => {
  let auth;
  let sessionId;
  let lotId;

  beforeEach(async () => {
    const { userId } = await createSeller();

    auth = await createAuthenticatedSession(userId);
    sessionId = await createTestSession(auth);
    lotId = await createTestLot();
  });

  // Test 9: Successful listing
  it('adds a listing successfully', async () => {
    const response = await addListingRequest(
      sessionId,
      auth,
      validListingData(lotId),
    ).expect(201);

    expect(response.body.lotId).toBe(String(lotId));
    expect(response.body.sessionId).toBe(String(sessionId));
    expect(response.body.startingPrice).toBe('100000.00');
    expect(response.body.listingStatus).toBe('SCHEDULED');

    const result = await pool.query(
      `SELECT lot_status
       FROM lot
       WHERE lot_id = $1`,
      [lotId],
    );

    expect(result.rows[0].lot_status).toBe('LISTED');
  });

  // Test 10: Starting price equals deposit
  it('rejects a starting price equal to the deposit', async () => {
    const data = validListingData(lotId);
    data.startingPrice = '5000.00';

    await addListingRequest(sessionId, auth, data).expect(400);
  });

  // Test 11: Starting price below deposit
  it('rejects a starting price below the deposit', async () => {
    const data = validListingData(lotId);
    data.startingPrice = '3000.00';

    await addListingRequest(sessionId, auth, data).expect(400);
  });

  // Test 12: Another seller
  it('rejects modifications by another seller', async () => {
    const { userId } = await createSeller();
    const otherAuth = await createAuthenticatedSession(userId);

    await addListingRequest(
      sessionId,
      otherAuth,
      validListingData(lotId),
    ).expect(403);
  });

  // Test 13: Missing lot
  it('rejects a missing lot', async () => {
    await addListingRequest(sessionId, auth, validListingData('999999')).expect(
      404,
    );
  });

  // Test 14: Duplicate active listing
  it('prevents duplicate active listings', async () => {
    const secondSessionId = await createTestSession(auth);

    await addListingRequest(sessionId, auth, validListingData(lotId)).expect(
      201,
    );

    await addListingRequest(
      secondSessionId,
      auth,
      validListingData(lotId),
    ).expect(409);
  });

  // Test 15: Sold lot
  it('rejects sold lots', async () => {
    const soldLotId = await createTestLot('SOLD');

    await addListingRequest(
      sessionId,
      auth,
      validListingData(soldLotId),
    ).expect(409);
  });

  // Test 16: LIVE session
  it('rejects adding listings to a live session', async () => {
    await pool.query(
      `UPDATE auction_session
       SET session_status = 'LIVE'
       WHERE session_id = $1`,
      [sessionId],
    );

    await addListingRequest(sessionId, auth, validListingData(lotId)).expect(
      409,
    );
  });

  // Test 17: Concurrent duplicate listings
  it('prevents concurrent listings for the same lot', async () => {
    const secondSessionId = await createTestSession(auth);

    const responses = await Promise.all([
      addListingRequest(sessionId, auth, validListingData(lotId)),
      addListingRequest(secondSessionId, auth, validListingData(lotId)),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);

    expect(statuses).toEqual([201, 409]);

    const result = await pool.query(
      `SELECT *
       FROM auction_listing
       WHERE lot_id = $1`,
      [lotId],
    );

    expect(result.rows.length).toBe(1);
  });
});

describe('Session validation and active account guards', () => {
  it.each(['0', '0.00', '1.001', 'NaN', '1000000000000'])(
    'rejects an invalid deposit amount: %s',
    async (depositAmount) => {
      const { userId } = await createSeller();
      const auth = await createAuthenticatedSession(userId);
      await createSessionRequest(auth, {
        ...validSessionData(),
        depositAmount,
      }).expect(400);
    },
  );

  it('accepts the smallest positive deposit', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);
    const response = await createSessionRequest(auth, {
      ...validSessionData(),
      depositAmount: '0.01',
    }).expect(201);
    expect(response.body.depositAmount).toBe('0.01');
  });

  it('rejects a start time already in the past according to PostgreSQL', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);
    const {
      rows: [times],
    } = await pool.query(`SELECT
      NOW() - INTERVAL '1 hour' AS start_time,
      NOW() + INTERVAL '1 hour' AS end_time`);
    await createSessionRequest(auth, {
      ...validSessionData(),
      startTime: times.start_time.toISOString(),
      endTime: times.end_time.toISOString(),
    }).expect(400);
  });

  it('rejects the old snake_case API payload', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);
    const data = validSessionData();
    await createSessionRequest(auth, {
      start_time: data.startTime,
      end_time: data.endTime,
      deposit_amount: data.depositAmount,
      session_type: data.sessionType,
    }).expect(400);
  });

  it('blocks all seller mutations for a suspended seller with an existing cookie', async () => {
    const { userId } = await createSeller();
    const auth = await createAuthenticatedSession(userId);
    const sessionId = await createTestSession(auth);
    const lotId = await createTestLot();
    await pool.query(
      "UPDATE users SET account_status = 'SUSPENDED' WHERE user_id = $1",
      [userId],
    );
    await createSessionRequest(auth, validSessionData()).expect(403);
    await addListingRequest(sessionId, auth, validListingData(lotId)).expect(
      403,
    );
    await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', auth.csrfToken)
      .expect(403);
    const {
      rows: [session],
    } = await pool.query(
      'SELECT session_status FROM auction_session WHERE session_id = $1',
      [sessionId],
    );
    expect(session.session_status).toBe('DRAFT');
    const {
      rows: [lot],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lotId,
    ]);
    expect(lot.lot_status).toBe('AVAILABLE');
  });
});

describe('Session type constraints', () => {
  it.each(['SINGLE_VEHICLES', 'BULK_AND_SCRAP'])(
    'accepts session type %s',
    async (sessionType) => {
      const { userId } = await createSeller();
      const auth = await createAuthenticatedSession(userId);
      const response = await createSessionRequest(auth, {
        ...validSessionData(),
        sessionType,
      }).expect(201);
      expect(response.body.sessionType).toBe(sessionType);
      const { rows } = await pool.query(
        'SELECT session_type FROM auction_session WHERE session_id = $1',
        [response.body.sessionId],
      );
      expect(rows[0].session_type).toBe(sessionType);
    },
  );

  it.each(['STANDARD', 'UNKNOWN', null, undefined])(
    'rejects invalid or missing session type %s',
    async (sessionType) => {
      const { userId } = await createSeller();
      const auth = await createAuthenticatedSession(userId);
      await createSessionRequest(auth, {
        ...validSessionData(),
        sessionType,
      }).expect(400);
      const { rows } = await pool.query(
        'SELECT COUNT(*)::int AS count FROM auction_session',
      );
      expect(rows[0].count).toBe(0);
    },
  );

  it.each([
    ['SINGLE_VEHICLES', 'SINGLE', 201],
    ['SINGLE_VEHICLES', 'BULK', 400],
    ['SINGLE_VEHICLES', 'SCRAP', 400],
    ['BULK_AND_SCRAP', 'SINGLE', 400],
    ['BULK_AND_SCRAP', 'BULK', 201],
    ['BULK_AND_SCRAP', 'SCRAP', 201],
  ])(
    'session %s with lot %s returns %i',
    async (sessionType, lotType, status) => {
      const { userId } = await createSeller();
      const auth = await createAuthenticatedSession(userId);
      const {
        body: { sessionId },
      } = await createSessionRequest(auth, {
        ...validSessionData(),
        sessionType,
      }).expect(201);
      const lotId = await createTestLot('AVAILABLE', lotType);
      await addListingRequest(sessionId, auth, validListingData(lotId)).expect(
        status,
      );
      const {
        rows: [lot],
      } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
        lotId,
      ]);
      const {
        rows: [listings],
      } = await pool.query(
        'SELECT COUNT(*)::int AS count FROM auction_listing WHERE lot_id = $1',
        [lotId],
      );
      expect(lot.lot_status).toBe(status === 201 ? 'LISTED' : 'AVAILABLE');
      expect(listings.count).toBe(status === 201 ? 1 : 0);
    },
  );
});
