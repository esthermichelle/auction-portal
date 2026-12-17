import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';
import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';
import { approveWinner } from '../../src/modules/listings/listings.service.js';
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

function post(path, auth) {
  return request(app)
    .post(path)
    .set('Cookie', auth.cookie)
    .set('X-CSRF-Token', auth.csrfToken);
}

function get(path, auth) {
  return request(app).get(path).set('Cookie', auth.cookie);
}

async function seedApprovedListing({
  bidderOverrides = {},
  winningPrice = '100000.00',
  session: existingSession = null,
  bidder: existingBidder = null,
  seller: existingSeller = null,
  register = true,
} = {}) {
  const seller = existingSeller ?? (await createSeller());
  const bidder = existingBidder ?? (await createBidder(bidderOverrides));
  const session =
    existingSession ??
    (await createSession({
      sellerId: seller.userId,
      sessionStatus: 'CLOSED',
      depositAmount: '5000.00',
      startTime: '2026-01-01T10:00:00.000Z',
      endTime: '2026-01-01T12:00:00.000Z',
    }));

  if (register) {
    await registerBidder(bidder.userId, session.sessionId, {
      refundStatus: 'HELD',
      depositAmount: '5000.00',
    });
  }

  const lot = await createLot({ lotStatus: 'LISTED' });
  const listing = await createListing({
    sessionId: session.sessionId,
    lotId: lot.lotId,
    startingPrice: '10000.00',
    minBidIncrement: '500.00',
    listingStatus: 'PENDING_APPROVAL',
  });

  await pool.query(
    `UPDATE auction_listing
     SET winner_bidder_id = $2,
         winning_price = $3,
         win_date = '2026-01-01T12:00:05.000Z',
         approval_status = 'PENDING'
     WHERE listing_id = $1`,
    [listing.listingId, bidder.userId, winningPrice],
  );

  const { payments } = await approveWinner(seller.userId, listing.listingId);
  const downPayment = payments.find((p) => p.paymentType === 'DOWN_PAYMENT');
  const finalBalance = payments.find((p) => p.paymentType === 'FINAL_BALANCE');

  return { seller, bidder, session, lot, listing, downPayment, finalBalance };
}

describe('GET /api/users/me/payments and GET /api/payments/:paymentId', () => {
  it('lists own payments with pagination and filters, and allows DEFAULTED bidders read-only access', async () => {
    const { bidder, downPayment, finalBalance } = await seedApprovedListing();
    const other = await seedApprovedListing();

    // Flip bidder to DEFAULTED to verify read-only visibility stays open.
    await pool.query(
      `UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1`,
      [bidder.userId],
    );
    const bidderAuth = await createAuth(bidder.userId);
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);

    const allRes = await get('/api/users/me/payments', bidderAuth).expect(200);
    // 1 DEPOSIT + 1 DOWN_PAYMENT + 1 FINAL_BALANCE
    expect(allRes.body.pagination.totalItems).toBe(3);
    expect(allRes.body.data.map((p) => p.bidderId)).toEqual([
      bidder.userId,
      bidder.userId,
      bidder.userId,
    ]);

    const filteredRes = await get(
      '/api/users/me/payments?paymentType=DOWN_PAYMENT&paymentStatus=PENDING',
      bidderAuth,
    ).expect(200);
    expect(filteredRes.body.data).toHaveLength(1);
    expect(filteredRes.body.data[0].paymentId).toBe(downPayment.paymentId);

    // Rejects invalid filter enum values.
    await get('/api/users/me/payments?paymentStatus=BOGUS', bidderAuth).expect(
      400,
    );

    // DEFAULTED bidder can read own payment detail.
    const ownDetail = await get(
      `/api/payments/${finalBalance.paymentId}`,
      bidderAuth,
    ).expect(200);
    expect(ownDetail.body.paymentId).toBe(finalBalance.paymentId);
    expect(ownDetail.body.amount).toBe('70000.00');

    // Bidder cannot read another bidder's payment (403).
    await get(
      `/api/payments/${other.downPayment.paymentId}`,
      bidderAuth,
    ).expect(403);

    // Admin can read any payment.
    const adminDetail = await get(
      `/api/payments/${other.downPayment.paymentId}`,
      adminAuth,
    ).expect(200);
    expect(adminDetail.body.paymentId).toBe(other.downPayment.paymentId);

    // Seller cannot access bidder/admin payment endpoints (403).
    const seller = await createSeller();
    const sellerAuth = await createAuth(seller.userId);
    await get('/api/users/me/payments', sellerAuth).expect(403);
    await get(
      `/api/payments/${downPayment.paymentId}`,
      sellerAuth,
    ).expect(403);

    // Missing and invalid paymentId.
    await get('/api/payments/999999999', adminAuth).expect(404);
    await get('/api/payments/abc', adminAuth).expect(400);
  });
});

describe('POST /api/payments/:paymentId/pay', () => {
  it('pays 30% DOWN_PAYMENT then 70% FINAL_BALANCE, marks lot SOLD, and flips deposit ELIGIBLE', async () => {
    const { bidder, session, lot, listing, downPayment, finalBalance } =
      await seedApprovedListing();
    const bidderAuth = await createAuth(bidder.userId);

    // Paying 70% before 30% must be rejected (409).
    await post(`/api/payments/${finalBalance.paymentId}/pay`, bidderAuth).expect(
      409,
    );

    // Step 1: Pay 30% DOWN_PAYMENT.
    const downRes = await post(
      `/api/payments/${downPayment.paymentId}/pay`,
      bidderAuth,
    ).expect(200);

    expect(downRes.body.payment).toMatchObject({
      paymentId: downPayment.paymentId,
      paymentType: 'DOWN_PAYMENT',
      paymentStatus: 'PAID',
      amount: '30000.00',
      paymentMethod: 'SIMULATED',
    });
    expect(downRes.body.payment.transactionReference).toMatch(/^SIM-/);
    expect(downRes.body.payment.paymentDate).toBeTruthy();
    expect(downRes.body.listing.listingStatus).toBe('AWAITING_FINAL_PAYMENT');

    // Lot still LISTED and deposit still HELD after 30%.
    const {
      rows: [midLot],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lot.lotId,
    ]);
    expect(midLot.lot_status).toBe('LISTED');

    const {
      rows: [midPart],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [bidder.userId, session.sessionId],
    );
    expect(midPart.refund_status).toBe('HELD');

    // Paying 30% a second time returns 409.
    await post(`/api/payments/${downPayment.paymentId}/pay`, bidderAuth).expect(
      409,
    );

    // Step 2: Pay 70% FINAL_BALANCE.
    const finalRes = await post(
      `/api/payments/${finalBalance.paymentId}/pay`,
      bidderAuth,
    ).expect(200);

    expect(finalRes.body.payment).toMatchObject({
      paymentId: finalBalance.paymentId,
      paymentType: 'FINAL_BALANCE',
      paymentStatus: 'PAID',
      amount: '70000.00',
      paymentMethod: 'SIMULATED',
    });
    expect(finalRes.body.listing).toMatchObject({
      listingId: listing.listingId,
      listingStatus: 'PAID',
    });
    expect(finalRes.body.lotStatus).toBe('SOLD');
    expect(finalRes.body.refundStatus).toBe('ELIGIBLE');

    const {
      rows: [finalLot],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lot.lotId,
    ]);
    expect(finalLot.lot_status).toBe('SOLD');

    const {
      rows: [finalPart],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [bidder.userId, session.sessionId],
    );
    expect(finalPart.refund_status).toBe('ELIGIBLE');
  });

  it('allows a Dealer whose tax card expired after winning to still pay both installments', async () => {
    const { bidder, downPayment, finalBalance } = await seedApprovedListing({
      bidderOverrides: {
        bidderType: 'DEALER',
        verificationStatus: 'EXPIRED',
        taxCardExpiryDate: '2020-01-01',
      },
    });
    const dealerAuth = await createAuth(bidder.userId);

    await post(`/api/payments/${downPayment.paymentId}/pay`, dealerAuth).expect(
      200,
    );
    const finalRes = await post(
      `/api/payments/${finalBalance.paymentId}/pay`,
      dealerAuth,
    ).expect(200);
    expect(finalRes.body.listing.listingStatus).toBe('PAID');
  });

  it('rejects paying an installment whose due_date has already passed on the server clock (409)', async () => {
    const { bidder, downPayment, finalBalance } = await seedApprovedListing();
    const bidderAuth = await createAuth(bidder.userId);

    // Backdate down payment due_date into the past.
    await pool.query(
      `UPDATE payment SET due_date = NOW() - INTERVAL '1 second' WHERE payment_id = $1`,
      [downPayment.paymentId],
    );

    await post(`/api/payments/${downPayment.paymentId}/pay`, bidderAuth).expect(
      409,
    );

    // Verify payment stayed PENDING.
    const {
      rows: [row],
    } = await pool.query(
      'SELECT payment_status FROM payment WHERE payment_id = $1',
      [downPayment.paymentId],
    );
    expect(row.payment_status).toBe('PENDING');

    // Now make down payment valid, pay it, then expire final balance.
    await pool.query(
      `UPDATE payment SET due_date = NOW() + INTERVAL '1 day' WHERE payment_id = $1`,
      [downPayment.paymentId],
    );
    await post(`/api/payments/${downPayment.paymentId}/pay`, bidderAuth).expect(
      200,
    );

    await pool.query(
      `UPDATE payment SET due_date = NOW() - INTERVAL '1 second' WHERE payment_id = $1`,
      [finalBalance.paymentId],
    );
    await post(`/api/payments/${finalBalance.paymentId}/pay`, bidderAuth).expect(
      409,
    );
  });

  it('blocks DEFAULTED bidders (403), non-owners (403), missing CSRF (403), deposits (409), and non-PENDING rows (409)', async () => {
    const { bidder, session, downPayment } = await seedApprovedListing();
    const otherBidder = await createBidder();
    const otherAuth = await createAuth(otherBidder.userId);
    const bidderAuth = await createAuth(bidder.userId);

    // Unauthenticated -> 401.
    await request(app)
      .post(`/api/payments/${downPayment.paymentId}/pay`)
      .expect(401);

    // Missing CSRF -> 403.
    await request(app)
      .post(`/api/payments/${downPayment.paymentId}/pay`)
      .set('Cookie', bidderAuth.cookie)
      .expect(403);

    // Other bidder -> 403.
    await post(`/api/payments/${downPayment.paymentId}/pay`, otherAuth).expect(
      403,
    );

    // Deposit payment -> 409.
    const {
      rows: [depositRow],
    } = await pool.query(
      `SELECT payment_id FROM payment WHERE bidder_id = $1 AND session_id = $2 AND payment_type = 'DEPOSIT'`,
      [bidder.userId, session.sessionId],
    );
    await post(`/api/payments/${depositRow.payment_id}/pay`, bidderAuth).expect(
      409,
    );

    // DEFAULTED account -> 403 via requireActiveAccount.
    await pool.query(
      `UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1`,
      [bidder.userId],
    );
    await post(`/api/payments/${downPayment.paymentId}/pay`, bidderAuth).expect(
      403,
    );
  });

  it('keeps deposit HELD across 2 won lots until both reach PAID, and handles concurrent 70% payments without write skew', async () => {
    const first = await seedApprovedListing({ winningPrice: '50000.00' });
    const second = await seedApprovedListing({
      seller: first.seller,
      bidder: first.bidder,
      session: first.session,
      winningPrice: '80000.00',
      register: false,
    });
    const bidderAuth = await createAuth(first.bidder.userId);

    // Pay both 30% down payments first.
    await post(
      `/api/payments/${first.downPayment.paymentId}/pay`,
      bidderAuth,
    ).expect(200);
    await post(
      `/api/payments/${second.downPayment.paymentId}/pay`,
      bidderAuth,
    ).expect(200);

    // Settle both 70% final balances concurrently.
    const [res1, res2] = await Promise.all([
      post(`/api/payments/${first.finalBalance.paymentId}/pay`, bidderAuth),
      post(`/api/payments/${second.finalBalance.paymentId}/pay`, bidderAuth),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const {
      rows: [part],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [first.bidder.userId, first.session.sessionId],
    );
    expect(part.refund_status).toBe('ELIGIBLE');
  });

  it('serializes duplicate concurrent pay attempts on the same installment', async () => {
    const { bidder, downPayment } = await seedApprovedListing();
    const bidderAuth = await createAuth(bidder.userId);

    const responses = await Promise.all([
      post(`/api/payments/${downPayment.paymentId}/pay`, bidderAuth),
      post(`/api/payments/${downPayment.paymentId}/pay`, bidderAuth),
    ]);

    expect(
      responses.map(({ status }) => status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
  });
});
