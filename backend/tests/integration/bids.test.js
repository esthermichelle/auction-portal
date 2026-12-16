import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import request from 'supertest';

import { app, createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';

import { resetDatabase } from '../helpers/db.js';

import {
  createBidder,
  createSeller,
  createAdmin,
} from '../helpers/factories.js';

import {
  createLiveAuction,
  createRegisteredBidder,
  insertBid,
  countBids,
} from '../helpers/bids-fixtures.js';


// Create a real database-backed authentication session.
// Authentication middleware is not mocked.
async function authenticateAs(userId) {
  const tokens = generateSessionTokens();

  await pool.query(
    `INSERT INTO user_sessions (
       session_id,
       secret_hash,
       csrf_token,
       user_id,
       expires_at
     )
     VALUES (
       $1, $2, $3, $4,
       NOW() + INTERVAL '1 hour'
     )`,
    [
      tokens.sessionId,
      tokens.secretHash,
      tokens.csrfToken,
      userId,
    ],
  );

  return {
    cookie:
      `${getSessionCookieName('test')}=${tokens.cookieValue}`,

    csrfToken: tokens.csrfToken,
  };
}


// Send an authenticated bid request.
function postBid(auth, { listingId, ...body }, targetApp = app) {
  return request(targetApp)
    .post(`/api/listings/${listingId}/bids`)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken)
    .send(body);
}


describe('Bidding HTTP API', () => {
  let auction;
  let bidder;
  let auth;

  beforeEach(async () => {
    await resetDatabase();

    auction = await createLiveAuction();

    bidder = await createRegisteredBidder(
      auction.sessionId,
    );

    auth = await authenticateAs(bidder.userId);
  });

  afterAll(async () => {
    await pool.end();
  });

  function validBody(amount = '10000.00') {
    return {
      listingId: String(auction.listingId),
      bidAmount: amount,
    };
  }

  function historyUrl(listingId = auction.listingId) {
    return `/api/listings/${listingId}/bids`;
  }


  // ==========================================
  // 1. Successful bidding
  // ==========================================

  it('accepts an eligible registered bidder', async () => {
    const response = await postBid(
      auth,
      validBody(),
    );

    expect(response.status).toBe(201);

    expect(response.body).toMatchObject({
      listingId: auction.listingId,
      bidderId: bidder.userId,
      bidAmount: '10000.00',
    });

    expect(response.body.bidId).toBeTruthy();
    expect(response.body.bidTimestamp).toBeTruthy();

    expect(await countBids(auction.listingId)).toBe(1);
  });


  it('accepts a valid higher bid', async () => {
    await postBid(auth, validBody());

    const response = await postBid(
      auth,
      { ...validBody('10500.00'), confirmSelfOutbid: true },
    );

    expect(response.status).toBe(201);
    expect(response.body.bidAmount).toBe('10500.00');

    expect(await countBids(auction.listingId)).toBe(2);
  });


  // ==========================================
  // 2. Authentication and authorization
  // ==========================================

  it('rejects unauthenticated users', async () => {
    const response = await request(app)
      .post(`/api/listings/${auction.listingId}/bids`)
      .send({ bidAmount: '10000.00' });

    expect(response.status).toBe(401);
    expect(await countBids(auction.listingId)).toBe(0);
  });


  it('rejects an invalid session cookie', async () => {
    const response = await request(app)
      .post(`/api/listings/${auction.listingId}/bids`)
      .set('Cookie', 'sid=invalid.invalid')
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ bidAmount: '10000.00' });

    expect(response.status).toBe(401);
  });


  it('rejects a Seller attempting to bid', async () => {
    const seller = await createSeller();

    const sellerAuth = await authenticateAs(
      seller.userId,
    );

    const response = await postBid(
      sellerAuth,
      validBody(),
    );

    expect(response.status).toBe(403);
    expect(await countBids(auction.listingId)).toBe(0);
  });


  it('rejects an Admin attempting to bid', async () => {
    const admin = await createAdmin();

    const adminAuth = await authenticateAs(
      admin.userId,
    );

    const response = await postBid(
      adminAuth,
      validBody(),
    );

    expect(response.status).toBe(403);
  });


  it('rejects requests without a CSRF token', async () => {
    const response = await request(app)
      .post(`/api/listings/${auction.listingId}/bids`)
      .set('Cookie', auth.cookie)
      .send({ bidAmount: '10000.00' });

    expect(response.status).toBe(403);
    expect(await countBids(auction.listingId)).toBe(0);
  });


  it('rejects an invalid CSRF token', async () => {
    const response = await request(app)
      .post(`/api/listings/${auction.listingId}/bids`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', 'invalid-token')
      .send({ bidAmount: '10000.00' });

    expect(response.status).toBe(403);
  });


  // ==========================================
  // 3. Request validation
  // ==========================================

  it.each([
    '0',
    '-100',
    '10000.123',
    'NaN',
    'Infinity',
    'abc',
    '1000000000000.00',
    null,
  ])('rejects invalid amount %s', async (amount) => {
    const response = await postBid(
      auth,
      validBody(amount),
    );

    expect(response.status).toBe(400);
    expect(await countBids(auction.listingId)).toBe(0);
  });


  it.each([
    '0',
    '-1',
    'abc',
    '9223372036854775808',
  ])('rejects invalid listing ID %s', async (listingId) => {
    const response = await postBid(auth, {
      listingId: listingId,
      bidAmount: '10000.00',
    });

    expect(response.status).toBe(400);
  });


  it('rejects a request with missing bid amount', async () => {
    const response = await postBid(auth, {
      listingId: String(auction.listingId),
    });

    expect(response.status).toBe(400);
  });


  it.each([
    ['bidderId', '999'],
    ['createdAt', '2000-01-01T00:00:00Z'],
    ['bidTimestamp', '2000-01-01T00:00:00Z'],
  ])('rejects client-controlled field %s', async (field, value) => {
    const response = await postBid(auth, {
      ...validBody(),
      [field]: value,
    });

    expect(response.status).toBe(400);
    expect(await countBids(auction.listingId)).toBe(0);
  });


  // ==========================================
  // 4. Eligibility and account status
  // ==========================================

  it.each([
    'SUSPENDED',
    'BANNED',
    'DEFAULTED',
  ])('rejects an account with status %s', async (status) => {
    await pool.query(
      `UPDATE users
       SET account_status = $1
       WHERE user_id = $2`,
      [status, bidder.userId],
    );

    const response = await postBid(
      auth,
      validBody(),
    );

    expect(response.status).toBe(403);
    expect(await countBids(auction.listingId)).toBe(0);
  });


  it('rejects an unverified bidder', async () => {
    await pool.query(
      `UPDATE bidder
       SET verification_status = 'PENDING'
       WHERE user_id = $1`,
      [bidder.userId],
    );

    const response = await postBid(
      auth,
      validBody(),
    );

    expect(response.status).toBe(403);
    expect(response.body.error).toBe('Bidder account must be verified');
  });


  it('rejects a dealer with an expired tax card', async () => {
    const dealer = await createRegisteredBidder(
      auction.sessionId,
      {
        bidderType: 'DEALER',
        taxCardExpiryDate: '2000-01-01',
      },
    );

    const dealerAuth = await authenticateAs(
      dealer.userId,
    );

    const response = await postBid(
      dealerAuth,
      validBody(),
    );

    expect(response.status).toBe(403);

    expect(response.body.error).toBe('Dealer tax card has expired');
  });


  // ==========================================
  // 5. Registration and payment
  // ==========================================

  it('rejects an unregistered bidder', async () => {
    const unregistered = await createBidder();

    const unregisteredAuth = await authenticateAs(
      unregistered.userId,
    );

    const response = await postBid(
      unregisteredAuth,
      validBody(),
    );

    expect(response.status).toBe(403);

    expect(response.body.error).toBe(
      'You must register for this auction session first',
    );
  });


  it('rejects an unpaid deposit', async () => {
    await pool.query(
      `UPDATE payment
       SET payment_status = 'PENDING'
       WHERE bidder_id = $1
         AND session_id = $2`,
      [bidder.userId, auction.sessionId],
    );

    const response = await postBid(
      auth,
      validBody(),
    );

    expect(response.status).toBe(403);

    expect(response.body.error).toBe(
      'A valid paid session deposit is required',
    );
  });


  // ==========================================
  // 6. Business rule errors
  // ==========================================

  it('returns 404 for a nonexistent listing', async () => {
    const response = await postBid(auth, {
      listingId: '9223372036854775807',
      bidAmount: '10000.00',
    });

    expect(response.status).toBe(404);
  });


  it('returns 409 for a bid below starting price', async () => {
    const response = await postBid(
      auth,
      validBody('9999.99'),
    );

    expect(response.status).toBe(409);

    expect(response.body.details.minimumNextBid).toBe(
      '10000.00',
    );
  });


  it('rejects equal bids and returns the new minimum', async () => {
    const first = await postBid(
      auth,
      validBody(),
    );

    expect(first.status).toBe(201);

    const second = await postBid(
      auth,
      validBody(),
    );

    expect(second.status).toBe(409);

    expect(second.body.details.minimumNextBid).toBe(
      '10500.00',
    );

    expect(await countBids(auction.listingId)).toBe(1);
  });


  it('rejects a bid with an insufficient increment', async () => {
    await postBid(auth, validBody());

    const response = await postBid(
      auth,
      validBody('10499.99'),
    );

    expect(response.status).toBe(409);

    expect(response.body.details.minimumNextBid).toBe(
      '10500.00',
    );
  });


  it('returns 409 when the session is suspended', async () => {
    await pool.query(
      `UPDATE auction_session
       SET session_status = 'SUSPENDED'
       WHERE session_id = $1`,
      [auction.sessionId],
    );

    const response = await postBid(
      auth,
      validBody(),
    );

    expect(response.status).toBe(409);

    expect(response.body.error).toBe(
      'Auction is not accepting bids',
    );
  });


  it('rejects an expired session still marked LIVE', async () => {
    await pool.query(
      `UPDATE auction_session
       SET start_time = NOW() - INTERVAL '2 hours',
           end_time = NOW() - INTERVAL '1 hour'
       WHERE session_id = $1`,
      [auction.sessionId],
    );

    const response = await postBid(
      auth,
      validBody(),
    );

    expect(response.status).toBe(409);
  });


  // ==========================================
  // 7. Public highest bid summary
  // ==========================================

  it('returns starting price when no bids exist', async () => {
    const response = await request(app)
      .get(historyUrl());

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      listingId: auction.listingId,
      startingPrice: '10000.00',
      highestBidId: null,
      highestBidAmount: null,
      minimumNextBid: '10000.00',
    });
  });


  it('returns the highest bid and minimum next bid', async () => {
    await insertBid(
      bidder.userId,
      auction.listingId,
      '10000.00',
    );

    await insertBid(
      bidder.userId,
      auction.listingId,
      '11000.00',
    );

    const response = await request(app)
      .get(historyUrl());

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      highestBidAmount: '11000.00',
      minimumNextBid: '11500.00',
    });

    expect(response.body).not.toHaveProperty(
      'bidderId',
    );

    expect(response.headers['cache-control']).toBe(
      'no-store',
    );
  });


  it('returns 404 for a nonexistent current bid listing', async () => {
    const response = await request(app).get(
      historyUrl('9223372036854775807'),
    );

    expect(response.status).toBe(404);
  });


  // ==========================================
  // 8. Public bid history API
  // ==========================================

  it('returns an empty history when no bids exist', async () => {
    const response = await request(app)
      .get(historyUrl());

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      listingId: auction.listingId,
      bids: [],
      pagination: { page: 1, limit: 20, totalItems: 0 },
    });
  });


  it('returns bid history newest first without bidder identities', async () => {
    for (const amount of [
      '10000.00',
      '10500.00',
      '11000.00',
    ]) {
      await insertBid(
        bidder.userId,
        auction.listingId,
        amount,
      );
    }

    const response = await request(app)
      .get(historyUrl());

    expect(response.status).toBe(200);

    expect(
      response.body.bids.map((bid) => bid.bidAmount),
    ).toEqual([
      '11000.00',
      '10500.00',
      '10000.00',
    ]);

    for (const bid of response.body.bids) {
      expect(bid).not.toHaveProperty('bidderId');
      expect(bid).toHaveProperty('bidTimestamp');
      expect(typeof bid.bidId).toBe('string');
      expect(typeof bid.bidAmount).toBe('string');
    }
  });


  it('supports bid history pagination', async () => {
    for (const amount of [
      '10000.00',
      '10500.00',
      '11000.00',
    ]) {
      await insertBid(
        bidder.userId,
        auction.listingId,
        amount,
      );
    }

    const response = await request(app)
      .get(`${historyUrl()}?limit=1&page=2`);

    expect(response.status).toBe(200);

    expect(response.body.pagination.limit).toBe(1);
    expect(response.body.pagination.page).toBe(2);
    expect(response.body.pagination.totalItems).toBe(3);
    expect(response.body.bids).toHaveLength(1);

    expect(response.body.bids[0].bidAmount).toBe(
      '10500.00',
    );
  });


  it.each([
    'limit=0',
    'limit=101',
    'limit=1.5',
    'page=-1',
    'page=abc',
    'page=9007199254740992',
  ])('rejects invalid pagination %s', async (query) => {
    const response = await request(app)
      .get(`${historyUrl()}?${query}`);

    expect(response.status).toBe(400);
  });


  it('does not mix histories from different listings', async () => {
    const otherAuction = await createLiveAuction();

    const otherBidder = await createRegisteredBidder(
      otherAuction.sessionId,
    );

    await insertBid(
      otherBidder.userId,
      otherAuction.listingId,
      '15000.00',
    );

    await insertBid(
      bidder.userId,
      auction.listingId,
      '10000.00',
    );

    const response = await request(app)
      .get(historyUrl());

    expect(response.status).toBe(200);

    expect(response.body.bids).toHaveLength(1);

    expect(response.body.bids[0].bidAmount).toBe(
      '10000.00',
    );
  });


  // ==========================================
  // 9. Public visibility
  // ==========================================

  it.each([
    'DRAFT',
    'PENDING_APPROVAL',
  ])('hides session status %s from public APIs', async (status) => {
    await pool.query(
      `UPDATE auction_session
       SET session_status = $1
       WHERE session_id = $2`,
      [status, auction.sessionId],
    );

    const response = await request(app).get(historyUrl());
    expect(response.status).toBe(404);
  });


  it('keeps cancelled listings publicly readable', async () => {
    await pool.query(
      `UPDATE auction_listing
       SET listing_status = 'CANCELLED'
       WHERE listing_id = $1`,
      [auction.listingId],
    );

    const response = await request(app).get(historyUrl());
    expect(response.status).toBe(200);
    expect(response.body.listingStatus).toBe('CANCELLED');
  });


  it('preserves history after an auction closes', async () => {
    await insertBid(
      bidder.userId,
      auction.listingId,
      '10000.00',
    );

    await pool.query(
      `UPDATE auction_session
       SET session_status = 'CLOSED'
       WHERE session_id = $1`,
      [auction.sessionId],
    );

    await pool.query(
      `UPDATE auction_listing
       SET listing_status = 'PENDING_APPROVAL'
       WHERE listing_id = $1`,
      [auction.listingId],
    );

    const response = await request(app)
      .get(historyUrl());

    expect(response.status).toBe(200);
    expect(response.body.bids).toHaveLength(1);
  });


  // ==========================================
  // 10. End-to-end HTTP concurrency
  // ==========================================

  it('accepts only one of two concurrent equal HTTP bids', async () => {
    const secondBidder = await createRegisteredBidder(
      auction.sessionId,
    );

    const secondAuth = await authenticateAs(
      secondBidder.userId,
    );

    const responses = await Promise.all([
      postBid(auth, validBody()),
      postBid(secondAuth, validBody()),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);

    expect(statuses).toEqual([201, 409]);

    expect(await countBids(auction.listingId)).toBe(1);

    const rejected = responses.find(
      (response) => response.status === 409,
    );

    expect(rejected.body.details.minimumNextBid).toBe(
      '10500.00',
    );

    const current = await request(app)
      .get(historyUrl());

    expect(current.status).toBe(200);

    expect(current.body.highestBidAmount).toBe(
      '10000.00',
    );
  }, 20000);
  it('returns cancelled sessions and their prior bid history', async () => {
    await insertBid(bidder.userId, auction.listingId, '10000.00');
    await pool.query("UPDATE auction_session SET session_status = 'CANCELLED' WHERE session_id = $1", [auction.sessionId]);
    await pool.query("UPDATE auction_listing SET listing_status = 'CANCELLED' WHERE listing_id = $1", [auction.listingId]);
    const response = await request(app).get(historyUrl());
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ sessionStatus: 'CANCELLED', listingStatus: 'CANCELLED', highestBidAmount: '10000.00' });
    expect(response.body.bids).toHaveLength(1);
  });

  it('returns totals and the highest bid even for an empty page', async () => {
    await insertBid(bidder.userId, auction.listingId, '10000.00');
    const response = await request(app).get(`${historyUrl()}?page=99&limit=1`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ bids: [], highestBidAmount: '10000.00', pagination: { totalItems: 1, totalPages: 1 } });
  });

  it('requires an explicit boolean confirmation for self-outbidding', async () => {
    expect((await postBid(auth, validBody())).status).toBe(201);
    const rejected = await postBid(auth, validBody('10500.00'));
    expect(rejected.status).toBe(409);
    expect(rejected.body.details).toMatchObject({
      code: 'SELF_OUTBID_CONFIRMATION_REQUIRED',
      highestBidAmount: '10000.00',
      minimumNextBid: '10500.00',
    });
    expect((await postBid(auth, { ...validBody('10500.00'), confirmSelfOutbid: 'true' })).status).toBe(400);
    expect((await postBid(auth, { ...validBody('10500.00'), confirmSelfOutbid: true })).status).toBe(201);
    expect(await countBids(auction.listingId)).toBe(2);
  });

  it('rate-limits one authenticated bidder without blocking another on the same IP', async () => {
    const limitedApp = createApp({ rateLimitOverrides: { placeBid: { limit: 1 } } });
    const other = await createRegisteredBidder(auction.sessionId);
    const otherAuth = await authenticateAs(other.userId);
    expect((await postBid(auth, validBody(), limitedApp)).status).toBe(201);
    const blocked = await postBid(auth, { ...validBody('10500.00'), confirmSelfOutbid: true }, limitedApp);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect((await postBid(otherAuth, validBody('10500.00'), limitedApp)).status).toBe(201);
  });

  it('enforces the default limit of 30 bid attempts per minute', async () => {
    // An empty overrides object enables rate limiting in the test environment
    // without replacing the real default configuration.
    const limitedApp = createApp({ rateLimitOverrides: {} });
    expect((await postBid(auth, validBody(), limitedApp)).status).toBe(201);

    for (let attempt = 2; attempt <= 30; attempt += 1) {
      const rejected = await postBid(auth, validBody(), limitedApp);
      expect(rejected.status).toBe(409);
    }

    const blocked = await postBid(
      auth,
      { ...validBody('10500.00'), confirmSelfOutbid: true },
      limitedApp,
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(await countBids(auction.listingId)).toBe(1);
  }, 20000);

  it('rejects a listing ID supplied in the body rather than only in the URL', async () => {
    const response = await request(app).post(historyUrl())
      .set('Cookie', auth.cookie).set('X-CSRF-Token', auth.csrfToken)
      .send({ listingId: auction.listingId, bidAmount: '10000.00' });
    expect(response.status).toBe(400);
    expect(await countBids(auction.listingId)).toBe(0);
  });

});
