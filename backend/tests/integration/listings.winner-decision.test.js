import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';
import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';
import { registerBidder } from '../helpers/bids-fixtures.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createListing,
  createLot,
  createSeller,
  createSession,
} from '../helpers/factories.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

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

function post(targetApp, path, auth) {
  return request(targetApp)
    .post(path)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

async function seedPendingApprovalScenario({
  winningPrice = '100000.00',
  startingPrice = '10000.00',
  depositAmount = '5000.00',
  sessionStatus = 'CLOSED',
  listingStatus = 'PENDING_APPROVAL',
  approvalStatus = 'PENDING',
  winnerOverrides = {},
  refundStatus = 'HELD',
} = {}) {
  const seller = await createSeller();
  const winner = await createBidder(winnerOverrides);
  const session = await createSession({
    sellerId: seller.userId,
    sessionStatus,
    depositAmount,
    startTime: '2026-01-01T10:00:00.000Z',
    endTime: '2026-01-01T12:00:00.000Z',
  });
  await registerBidder(winner.userId, session.sessionId, {
    refundStatus,
    depositAmount,
  });

  const lot = await createLot({ lotStatus: 'LISTED' });
  const listing = await createListing({
    sessionId: session.sessionId,
    lotId: lot.lotId,
    startingPrice,
    minBidIncrement: '500.00',
    listingStatus,
  });

  if (winningPrice !== null) {
    await pool.query(
      `UPDATE auction_listing
       SET winner_bidder_id = $2,
           winning_price = $3,
           win_date = '2026-01-01T12:00:05.000Z',
           approval_status = $4
       WHERE listing_id = $1`,
      [listing.listingId, winner.userId, winningPrice, approvalStatus],
    );
  }

  return { seller, winner, session, lot, listing };
}

async function addWonListingToSession({
  sessionId,
  winnerBidderId,
  listingStatus = 'PENDING_APPROVAL',
  approvalStatus = 'PENDING',
  lotStatus = 'LISTED',
  winningPrice = '25000.00',
}) {
  const lot = await createLot({ lotStatus });
  const listing = await createListing({
    sessionId,
    lotId: lot.lotId,
    startingPrice: '10000.00',
    minBidIncrement: '500.00',
    listingStatus,
  });

  await pool.query(
    `UPDATE auction_listing
     SET winner_bidder_id = $2,
         winning_price = $3,
         win_date = '2026-01-01T12:00:05.000Z',
         approval_status = $4
     WHERE listing_id = $1`,
    [listing.listingId, winnerBidderId, winningPrice, approvalStatus],
  );

  return { lot, listing };
}

describe('POST /api/listings/:listingId/approve-winner', () => {
  it('approves a pending winner and creates 30% DOWN_PAYMENT and 70% FINAL_BALANCE rows in SQL', async () => {
    const { seller, winner, session, lot, listing } =
      await seedPendingApprovalScenario({ winningPrice: '100000.00' });
    const sellerAuth = await createAuth(seller.userId);

    const res = await post(
      app,
      `/api/listings/${listing.listingId}/approve-winner`,
      sellerAuth,
    ).expect(200);

    expect(res.body.listing).toMatchObject({
      listingId: listing.listingId,
      sessionId: session.sessionId,
      lotId: lot.lotId,
      listingStatus: 'AWAITING_DOWN_PAYMENT',
      winnerBidderId: winner.userId,
      winningPrice: '100000.00',
      approvalStatus: 'APPROVED',
      approvedBySellerId: seller.userId,
    });
    expect(res.body.listing.approvalDate).toBeTruthy();

    expect(res.body.payments).toHaveLength(2);
    const [downPayment, finalBalance] = res.body.payments;
    expect(downPayment).toMatchObject({
      paymentType: 'DOWN_PAYMENT',
      paymentStatus: 'PENDING',
      amount: '30000.00',
      bidderId: winner.userId,
      sessionId: null,
      listingId: listing.listingId,
      paymentDate: null,
    });
    expect(finalBalance).toMatchObject({
      paymentType: 'FINAL_BALANCE',
      paymentStatus: 'PENDING',
      amount: '70000.00',
      bidderId: winner.userId,
      sessionId: null,
      listingId: listing.listingId,
      paymentDate: null,
    });

    // Verify exact default due-date offsets (3 days and 7 days from approval_date) in SQL.
    const { rows: dueChecks } = await pool.query(
      `SELECT
         p.payment_type,
         (p.due_date = al.approval_date + INTERVAL '3 days') AS is_3_days,
         (p.due_date = al.approval_date + INTERVAL '7 days') AS is_7_days
       FROM payment p
       JOIN auction_listing al ON al.listing_id = p.listing_id
       WHERE p.listing_id = $1
       ORDER BY p.payment_id`,
      [listing.listingId],
    );
    expect(dueChecks).toEqual([
      { payment_type: 'DOWN_PAYMENT', is_3_days: true, is_7_days: false },
      { payment_type: 'FINAL_BALANCE', is_3_days: false, is_7_days: true },
    ]);

    // Lot remains LISTED and deposit remains HELD.
    const {
      rows: [lotRow],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lot.lotId,
    ]);
    expect(lotRow.lot_status).toBe('LISTED');

    const {
      rows: [partRow],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [winner.userId, session.sessionId],
    );
    expect(partRow.refund_status).toBe('HELD');
  });

  it('uses custom due-day offsets from app.locals.config', async () => {
    const customConfig = parseEnv({
      NODE_ENV: 'test',
      DATABASE_URL: process.env.DATABASE_URL,
      DOWN_PAYMENT_DUE_DAYS: '2',
      FINAL_BALANCE_DUE_DAYS: '10',
    });
    const customApp = createApp({ config: customConfig });

    const { seller, listing } = await seedPendingApprovalScenario();
    const sellerAuth = await createAuth(seller.userId);

    await post(
      customApp,
      `/api/listings/${listing.listingId}/approve-winner`,
      sellerAuth,
    ).expect(200);

    const { rows } = await pool.query(
      `SELECT
         p.payment_type,
         (p.due_date = al.approval_date + INTERVAL '2 days') AS is_2_days,
         (p.due_date = al.approval_date + INTERVAL '10 days') AS is_10_days
       FROM payment p
       JOIN auction_listing al ON al.listing_id = p.listing_id
       WHERE p.listing_id = $1
       ORDER BY p.payment_id`,
      [listing.listingId],
    );
    expect(rows).toEqual([
      { payment_type: 'DOWN_PAYMENT', is_2_days: true, is_10_days: false },
      { payment_type: 'FINAL_BALANCE', is_2_days: false, is_10_days: true },
    ]);
  });

  it.each([
    ['100.01', '30.00', '70.01'],
    ['333.33', '100.00', '233.33'],
    ['999999999999.99', '300000000000.00', '699999999999.99'],
    ['0.05', '0.02', '0.03'],
    ['0.02', '0.01', '0.01'],
  ])(
    'computes exact piastre-accurate SQL 30/70 split for %s -> %s + %s',
    async (winningPrice, expectedDown, expectedFinal) => {
      const { seller, listing } = await seedPendingApprovalScenario({
        winningPrice,
        startingPrice: '0.02',
        depositAmount: '0.01',
      });
      const sellerAuth = await createAuth(seller.userId);

      const res = await post(
        app,
        `/api/listings/${listing.listingId}/approve-winner`,
        sellerAuth,
      ).expect(200);

      const byType = Object.fromEntries(
        res.body.payments.map((p) => [p.paymentType, p.amount]),
      );
      expect(byType).toEqual({
        DOWN_PAYMENT: expectedDown,
        FINAL_BALANCE: expectedFinal,
      });

      const {
        rows: [sumCheck],
      } = await pool.query(
        `SELECT SUM(amount) = $2::numeric AS exact_match
         FROM payment
         WHERE listing_id = $1`,
        [listing.listingId, winningPrice],
      );
      expect(sumCheck.exact_match).toBe(true);
    },
  );

  it.each(['DEFAULTED', 'BANNED', 'SUSPENDED'])(
    'rejects approving a winner whose account_status is %s (409)',
    async (accountStatus) => {
      const { seller, listing } = await seedPendingApprovalScenario({
        winnerOverrides: { accountStatus },
      });
      const sellerAuth = await createAuth(seller.userId);

      await post(
        app,
        `/api/listings/${listing.listingId}/approve-winner`,
        sellerAuth,
      ).expect(409);

      const {
        rows: [listingRow],
      } = await pool.query(
        'SELECT listing_status, approval_status FROM auction_listing WHERE listing_id = $1',
        [listing.listingId],
      );
      expect(listingRow).toEqual({
        listing_status: 'PENDING_APPROVAL',
        approval_status: 'PENDING',
      });

      const { rows: payments } = await pool.query(
        'SELECT payment_id FROM payment WHERE listing_id = $1',
        [listing.listingId],
      );
      expect(payments).toEqual([]);
    },
  );

  it('rejects non-owner seller (403), bidder/admin roles (403), missing auth (401), missing CSRF (403), and invalid/missing IDs', async () => {
    const { seller, winner, listing } = await seedPendingApprovalScenario();
    const otherSeller = await createSeller();
    const admin = await createAdmin();

    const sellerAuth = await createAuth(seller.userId);
    const otherSellerAuth = await createAuth(otherSeller.userId);
    const adminAuth = await createAuth(admin.userId);
    const bidderAuth = await createAuth(winner.userId);

    await request(app)
      .post(`/api/listings/${listing.listingId}/approve-winner`)
      .expect(401);

    await request(app)
      .post(`/api/listings/${listing.listingId}/approve-winner`)
      .set('Cookie', sellerAuth.cookie)
      .expect(403);

    await post(
      app,
      `/api/listings/${listing.listingId}/approve-winner`,
      bidderAuth,
    ).expect(403);

    await post(
      app,
      `/api/listings/${listing.listingId}/approve-winner`,
      adminAuth,
    ).expect(403);

    await post(
      app,
      `/api/listings/${listing.listingId}/approve-winner`,
      otherSellerAuth,
    ).expect(403);

    await post(app, '/api/listings/not-an-id/approve-winner', sellerAuth).expect(
      400,
    );

    await post(app, '/api/listings/999999999/approve-winner', sellerAuth).expect(
      404,
    );
  });

  it('rejects approving listings not in PENDING_APPROVAL or sessions not CLOSED (409)', async () => {
    const notPending = await seedPendingApprovalScenario({
      listingStatus: 'LIVE',
      sessionStatus: 'LIVE',
      winningPrice: null,
      approvalStatus: null,
    });
    const auth1 = await createAuth(notPending.seller.userId);
    await post(
      app,
      `/api/listings/${notPending.listing.listingId}/approve-winner`,
      auth1,
    ).expect(409);

    const alreadyApproved = await seedPendingApprovalScenario({
      listingStatus: 'AWAITING_DOWN_PAYMENT',
      approvalStatus: 'APPROVED',
    });
    const auth2 = await createAuth(alreadyApproved.seller.userId);
    await post(
      app,
      `/api/listings/${alreadyApproved.listing.listingId}/approve-winner`,
      auth2,
    ).expect(409);
  });

  it('serializes concurrent approve-winner requests so only one succeeds and inserts 2 installments', async () => {
    const { seller, listing } = await seedPendingApprovalScenario();
    const sellerAuth = await createAuth(seller.userId);

    const responses = await Promise.all([
      post(
        app,
        `/api/listings/${listing.listingId}/approve-winner`,
        sellerAuth,
      ),
      post(
        app,
        `/api/listings/${listing.listingId}/approve-winner`,
        sellerAuth,
      ),
    ]);

    expect(
      responses.map(({ status }) => status).sort((a, b) => a - b),
    ).toEqual([200, 409]);

    const { rows: payments } = await pool.query(
      'SELECT payment_type FROM payment WHERE listing_id = $1 ORDER BY payment_type',
      [listing.listingId],
    );
    expect(payments).toEqual([
      { payment_type: 'DOWN_PAYMENT' },
      { payment_type: 'FINAL_BALANCE' },
    ]);
  });
});

describe('POST /api/listings/:listingId/reject-winner', () => {
  it('rejects the winner, releases the lot to AVAILABLE, and marks single-win bidder deposit ELIGIBLE', async () => {
    const { seller, winner, session, lot, listing } =
      await seedPendingApprovalScenario();
    const sellerAuth = await createAuth(seller.userId);

    const res = await post(
      app,
      `/api/listings/${listing.listingId}/reject-winner`,
      sellerAuth,
    ).expect(200);

    expect(res.body.listing).toMatchObject({
      listingId: listing.listingId,
      sessionId: session.sessionId,
      lotId: lot.lotId,
      listingStatus: 'REJECTED',
      winnerBidderId: winner.userId,
      approvalStatus: 'REJECTED',
      approvedBySellerId: seller.userId,
    });
    expect(res.body.listing.approvalDate).toBeTruthy();

    const {
      rows: [lotRow],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lot.lotId,
    ]);
    expect(lotRow.lot_status).toBe('AVAILABLE');

    const {
      rows: [partRow],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [winner.userId, session.sessionId],
    );
    expect(partRow.refund_status).toBe('ELIGIBLE');

    const { rows: payments } = await pool.query(
      'SELECT payment_id FROM payment WHERE listing_id = $1',
      [listing.listingId],
    );
    expect(payments).toEqual([]);
  });

  it('keeps deposit HELD while another won lot is still unsettled, then flips ELIGIBLE once all won lots are PAID or REJECTED', async () => {
    const { seller, winner, session, listing: listing1 } =
      await seedPendingApprovalScenario();
    const { listing: listing2 } = await addWonListingToSession({
      sessionId: session.sessionId,
      winnerBidderId: winner.userId,
      listingStatus: 'PENDING_APPROVAL',
    });
    const { listing: listing3 } = await addWonListingToSession({
      sessionId: session.sessionId,
      winnerBidderId: winner.userId,
      listingStatus: 'PAID',
      approvalStatus: 'APPROVED',
      lotStatus: 'SOLD',
    });
    expect(listing3.listingId).toBeTruthy();

    const sellerAuth = await createAuth(seller.userId);

    // Rejecting listing1 while listing2 is still PENDING_APPROVAL keeps deposit HELD.
    await post(
      app,
      `/api/listings/${listing1.listingId}/reject-winner`,
      sellerAuth,
    ).expect(200);

    const {
      rows: [midPart],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [winner.userId, session.sessionId],
    );
    expect(midPart.refund_status).toBe('HELD');

    // Rejecting listing2 leaves all 3 won lots in (REJECTED, REJECTED, PAID) -> ELIGIBLE.
    await post(
      app,
      `/api/listings/${listing2.listingId}/reject-winner`,
      sellerAuth,
    ).expect(200);

    const {
      rows: [finalPart],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [winner.userId, session.sessionId],
    );
    expect(finalPart.refund_status).toBe('ELIGIBLE');
  });

  it('allows rejecting a PENDING_APPROVAL lot for a DEFAULTED bidder without overwriting a FORFEITED deposit', async () => {
    const { seller, winner, session, lot, listing } =
      await seedPendingApprovalScenario({
        winnerOverrides: { accountStatus: 'DEFAULTED' },
        refundStatus: 'FORFEITED',
      });
    await addWonListingToSession({
      sessionId: session.sessionId,
      winnerBidderId: winner.userId,
      listingStatus: 'DEFAULTED',
      approvalStatus: 'APPROVED',
      lotStatus: 'AVAILABLE',
    });

    const sellerAuth = await createAuth(seller.userId);

    await post(
      app,
      `/api/listings/${listing.listingId}/reject-winner`,
      sellerAuth,
    ).expect(200);

    const {
      rows: [lotRow],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lot.lotId,
    ]);
    expect(lotRow.lot_status).toBe('AVAILABLE');

    const {
      rows: [partRow],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [winner.userId, session.sessionId],
    );
    expect(partRow.refund_status).toBe('FORFEITED');
  });

  it('prevents write skew when two won lots for the same bidder are rejected concurrently', async () => {
    const { seller, winner, session, listing: listing1 } =
      await seedPendingApprovalScenario();
    const { listing: listing2 } = await addWonListingToSession({
      sessionId: session.sessionId,
      winnerBidderId: winner.userId,
      listingStatus: 'PENDING_APPROVAL',
    });
    const sellerAuth = await createAuth(seller.userId);

    const [res1, res2] = await Promise.all([
      post(app, `/api/listings/${listing1.listingId}/reject-winner`, sellerAuth),
      post(app, `/api/listings/${listing2.listingId}/reject-winner`, sellerAuth),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const {
      rows: [partRow],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [winner.userId, session.sessionId],
    );
    expect(partRow.refund_status).toBe('ELIGIBLE');
  });

  it('serializes simultaneous approve-winner and reject-winner on the same listing', async () => {
    const { seller, lot, listing } = await seedPendingApprovalScenario();
    const sellerAuth = await createAuth(seller.userId);

    const responses = await Promise.all([
      post(
        app,
        `/api/listings/${listing.listingId}/approve-winner`,
        sellerAuth,
      ),
      post(
        app,
        `/api/listings/${listing.listingId}/reject-winner`,
        sellerAuth,
      ),
    ]);

    expect(
      responses.map(({ status }) => status).sort((a, b) => a - b),
    ).toEqual([200, 409]);

    const {
      rows: [listingRow],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listing.listingId],
    );
    const {
      rows: [lotRow],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lot.lotId,
    ]);
    const { rows: payments } = await pool.query(
      'SELECT payment_id FROM payment WHERE listing_id = $1',
      [listing.listingId],
    );

    if (listingRow.listing_status === 'AWAITING_DOWN_PAYMENT') {
      expect(lotRow.lot_status).toBe('LISTED');
      expect(payments).toHaveLength(2);
    } else {
      expect(listingRow.listing_status).toBe('REJECTED');
      expect(lotRow.lot_status).toBe('AVAILABLE');
      expect(payments).toHaveLength(0);
    }
  });

  it('enforces ownership (403) and invalid state rejection (409)', async () => {
    const { seller, listing } = await seedPendingApprovalScenario();
    const otherSeller = await createSeller();
    const otherAuth = await createAuth(otherSeller.userId);

    await post(
      app,
      `/api/listings/${listing.listingId}/reject-winner`,
      otherAuth,
    ).expect(403);

    const sellerAuth = await createAuth(seller.userId);
    await post(
      app,
      `/api/listings/${listing.listingId}/reject-winner`,
      sellerAuth,
    ).expect(200);

    // Second rejection fails with 409.
    await post(
      app,
      `/api/listings/${listing.listingId}/reject-winner`,
      sellerAuth,
    ).expect(409);
  });
});
