import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import {
  approveWinner,
  rejectWinner,
} from '../../src/modules/listings/listings.service.js';
import { payInstallment } from '../../src/modules/payments/payments.service.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createListing,
  createLot,
  createSeller,
  createSession,
} from '../helpers/factories.js';
import { createAuth, seedWonListing } from '../helpers/payments-fixtures.js';

function getMyWins(queryString, auth) {
  const path = queryString
    ? `/api/users/me/wins?${queryString}`
    : '/api/users/me/wins';
  const req = request(app).get(path);
  return auth ? req.set('Cookie', auth.cookie) : req;
}

describe('GET /api/users/me/wins (Bidder My Wins & Payments)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces authentication (401), BIDDER RBAC (403), Cache-Control: no-store, and is not shadowed by /api/users/:userId', async () => {
    const admin = await createAdmin();
    const seller = await createSeller();
    const adminAuth = await createAuth(admin.userId);
    const sellerAuth = await createAuth(seller.userId);

    const unauth = await getMyWins('').expect(401);
    expect(unauth.headers['cache-control']).toBe('no-store');

    // If shadowed by /api/users/:userId, Admin would get 400 (invalid userId "me")
    // or 404 instead of 403 from requireRole(BIDDER).
    const adminRes = await getMyWins('', adminAuth).expect(403);
    expect(adminRes.headers['cache-control']).toBe('no-store');

    const sellerRes = await getMyWins('', sellerAuth).expect(403);
    expect(sellerRes.headers['cache-control']).toBe('no-store');
  });

  it('validates query parameters strictly and rejects non-won listingStatus values (400)', async () => {
    const bidder = await createBidder();
    const bidderAuth = await createAuth(bidder.userId);

    for (const invalidStatus of [
      'SCHEDULED',
      'LIVE',
      'UNSOLD',
      'CANCELLED',
      'BOGUS',
    ]) {
      await getMyWins(`listingStatus=${invalidStatus}`, bidderAuth).expect(400);
    }

    await getMyWins('page=0', bidderAuth).expect(400);
    await getMyWins('limit=101', bidderAuth).expect(400);
    await getMyWins('extra=1', bidderAuth).expect(400);
  });

  it('returns only own wins with multi-installment rows (no fan-out), empty installments for pending/rejected, and exact string money/IDs', async () => {
    const seller = await createSeller();
    const bidder = await createBidder({ bidderType: 'DEALER' });
    const otherBidder = await createBidder({ bidderType: 'DEALER' });
    const bidderAuth = await createAuth(bidder.userId);

    const singleSession = await createSession({
      sellerId: seller.userId,
      sessionStatus: 'CLOSED',
      sessionType: 'SINGLE_VEHICLES',
      depositAmount: '5000.00',
    });
    const bulkSession = await createSession({
      sellerId: seller.userId,
      sessionStatus: 'CLOSED',
      sessionType: 'BULK_AND_SCRAP',
      depositAmount: '5000.00',
    });

    // 1. Approved & partially paid listing (2 installments: DOWN_PAYMENT PAID, FINAL_BALANCE PENDING).
    const awaitingFinal = await seedWonListing({
      seller,
      bidder,
      session: singleSession,
      winningPrice: '100000.00',
      register: true,
      approve: true,
    });
    await payInstallment(bidder.userId, awaitingFinal.downPayment.paymentId);

    // 2. Approved & awaiting down payment on a SCRAP lot (2 PENDING installments).
    const scrapLot = await createLot({ lotType: 'SCRAP', lotStatus: 'LISTED' });
    const scrapListing = await createListing({
      sessionId: bulkSession.sessionId,
      lotId: scrapLot.lotId,
      startingPrice: '20000.00',
      minBidIncrement: '1000.00',
      listingStatus: 'PENDING_APPROVAL',
    });
    await pool.query(
      `UPDATE auction_listing
       SET winner_bidder_id = $2,
           winning_price = '50000.00',
           win_date = '2026-01-03T12:00:00.000Z',
           approval_status = 'PENDING'
       WHERE listing_id = $1`,
      [scrapListing.listingId, bidder.userId],
    );
    const { payments: scrapPayments } = await approveWinner(
      seller.userId,
      scrapListing.listingId,
    );

    // 3. PENDING_APPROVAL win (0 installments -> []).
    const pendingWin = await seedWonListing({
      seller,
      bidder,
      session: singleSession,
      winningPrice: '30000.00',
      register: false,
      approve: false,
    });

    // 4. REJECTED win (0 installments -> []).
    const rejectedWin = await seedWonListing({
      seller,
      bidder,
      session: singleSession,
      winningPrice: '25000.00',
      register: false,
      approve: false,
    });
    await rejectWinner(seller.userId, rejectedWin.listing.listingId);

    // 5. Another bidder's win (must never be returned).
    await seedWonListing({
      seller,
      bidder: otherBidder,
      session: singleSession,
      winningPrice: '90000.00',
      register: true,
      approve: true,
    });

    // Set deterministic win_date order: scrapListing (Jan 4) > awaitingFinal (Jan 3) > pendingWin (Jan 2) > rejectedWin (NULL last).
    await pool.query(
      `UPDATE auction_listing SET win_date = '2026-01-04T12:00:00.000Z' WHERE listing_id = $1`,
      [scrapListing.listingId],
    );
    await pool.query(
      `UPDATE auction_listing SET win_date = '2026-01-03T12:00:00.000Z' WHERE listing_id = $1`,
      [awaitingFinal.listing.listingId],
    );
    await pool.query(
      `UPDATE auction_listing SET win_date = '2026-01-02T12:00:00.000Z' WHERE listing_id = $1`,
      [pendingWin.listing.listingId],
    );
    await pool.query(
      `UPDATE auction_listing SET win_date = NULL WHERE listing_id = $1`,
      [rejectedWin.listing.listingId],
    );

    const allRes = await getMyWins('', bidderAuth).expect(200);
    expect(allRes.headers['cache-control']).toBe('no-store');

    // 4 won listings (NOT 6 from 4 installments + 2 zero-installment listings).
    expect(allRes.body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 4,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });

    expect(allRes.body.data.map((w) => w.listingId)).toEqual([
      scrapListing.listingId,
      awaitingFinal.listing.listingId,
      pendingWin.listing.listingId,
      rejectedWin.listing.listingId,
    ]);

    // Check scrap listing (AWAITING_DOWN_PAYMENT) with 2 installments ordered by paymentId ASC.
    const sortedScrapPayments = [...scrapPayments].sort(
      (a, b) => Number(BigInt(a.paymentId) - BigInt(b.paymentId)),
    );
    expect(allRes.body.data[0]).toEqual({
      listingId: scrapListing.listingId,
      sessionId: bulkSession.sessionId,
      sessionType: 'BULK_AND_SCRAP',
      lotId: scrapLot.lotId,
      lotType: 'SCRAP',
      winningPrice: '50000.00',
      winDate: '2026-01-04T12:00:00.000Z',
      listingStatus: 'AWAITING_DOWN_PAYMENT',
      approvalStatus: 'APPROVED',
      approvalDate: expect.any(String),
      installments: [
        {
          paymentId: sortedScrapPayments[0].paymentId,
          paymentType: sortedScrapPayments[0].paymentType,
          paymentStatus: 'PENDING',
          amount: sortedScrapPayments[0].amount,
          dueDate: expect.stringMatching(/Z$/),
          paymentDate: null,
          transactionReference: null,
        },
        {
          paymentId: sortedScrapPayments[1].paymentId,
          paymentType: sortedScrapPayments[1].paymentType,
          paymentStatus: 'PENDING',
          amount: sortedScrapPayments[1].amount,
          dueDate: expect.stringMatching(/Z$/),
          paymentDate: null,
          transactionReference: null,
        },
      ],
    });

    // Check awaitingFinal listing: DOWN_PAYMENT PAID + FINAL_BALANCE PENDING.
    expect(allRes.body.data[1]).toMatchObject({
      listingId: awaitingFinal.listing.listingId,
      sessionId: singleSession.sessionId,
      sessionType: 'SINGLE_VEHICLES',
      lotId: awaitingFinal.lot.lotId,
      lotType: 'SINGLE',
      winningPrice: '100000.00',
      winDate: '2026-01-03T12:00:00.000Z',
      listingStatus: 'AWAITING_FINAL_PAYMENT',
      approvalStatus: 'APPROVED',
    });
    expect(allRes.body.data[1].installments).toEqual([
      {
        paymentId: awaitingFinal.downPayment.paymentId,
        paymentType: 'DOWN_PAYMENT',
        paymentStatus: 'PAID',
        amount: '30000.00',
        dueDate: expect.stringMatching(/Z$/),
        paymentDate: expect.stringMatching(/Z$/),
        transactionReference: expect.stringMatching(/^SIM-/),
      },
      {
        paymentId: awaitingFinal.finalBalance.paymentId,
        paymentType: 'FINAL_BALANCE',
        paymentStatus: 'PENDING',
        amount: '70000.00',
        dueDate: expect.stringMatching(/Z$/),
        paymentDate: null,
        transactionReference: null,
      },
    ]);

    // PENDING_APPROVAL and REJECTED listings both return installments: [].
    expect(allRes.body.data[2]).toMatchObject({
      listingId: pendingWin.listing.listingId,
      listingStatus: 'PENDING_APPROVAL',
      approvalStatus: 'PENDING',
      approvalDate: null,
      installments: [],
    });
    expect(allRes.body.data[3]).toMatchObject({
      listingId: rejectedWin.listing.listingId,
      listingStatus: 'REJECTED',
      approvalStatus: 'REJECTED',
      winDate: null,
      installments: [],
    });

    // Pagination without fan-out: limit=2 returns 2 listings, each with both installments intact.
    const page1 = await getMyWins('page=1&limit=2', bidderAuth).expect(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.data[0].installments).toHaveLength(2);
    expect(page1.body.data[1].installments).toHaveLength(2);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      totalItems: 4,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const emptyPage = await getMyWins('page=5&limit=2', bidderAuth).expect(200);
    expect(emptyPage.body.data).toEqual([]);
    expect(emptyPage.body.pagination).toEqual({
      page: 5,
      limit: 2,
      totalItems: 4,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
    });

    // Filter by listingStatus.
    const filtered = await getMyWins(
      'listingStatus=AWAITING_FINAL_PAYMENT',
      bidderAuth,
    ).expect(200);
    expect(filtered.body.data.map((w) => w.listingId)).toEqual([
      awaitingFinal.listing.listingId,
    ]);
    expect(filtered.body.pagination.totalItems).toBe(1);

    const noPaid = await getMyWins('listingStatus=PAID', bidderAuth).expect(
      200,
    );
    expect(noPaid.body.data).toEqual([]);
    expect(noPaid.body.pagination.totalItems).toBe(0);
  });

  it('allows DEFAULTED bidders and Dealers with expired tax cards to view their wins', async () => {
    // 1. DEFAULTED bidder retaining read-only access to both PAID and DEFAULTED wins.
    const paidWin = await seedWonListing({ winningPrice: '60000.00' });
    await payInstallment(paidWin.bidder.userId, paidWin.downPayment.paymentId);
    await payInstallment(paidWin.bidder.userId, paidWin.finalBalance.paymentId);

    const defaultedWin = await seedWonListing({
      seller: paidWin.seller,
      bidder: paidWin.bidder,
      session: paidWin.session,
      winningPrice: '40000.00',
      register: false,
      approve: true,
    });
    await pool.query(
      `UPDATE auction_listing SET listing_status = 'DEFAULTED' WHERE listing_id = $1`,
      [defaultedWin.listing.listingId],
    );
    await pool.query(
      `UPDATE users SET account_status = 'DEFAULTED' WHERE user_id = $1`,
      [paidWin.bidder.userId],
    );

    const defaultedAuth = await createAuth(paidWin.bidder.userId);
    const defaultedRes = await getMyWins('', defaultedAuth).expect(200);
    expect(defaultedRes.headers['cache-control']).toBe('no-store');
    expect(defaultedRes.body.pagination.totalItems).toBe(2);

    const onlyDefaulted = await getMyWins(
      'listingStatus=DEFAULTED',
      defaultedAuth,
    ).expect(200);
    expect(onlyDefaulted.body.data.map((w) => w.listingId)).toEqual([
      defaultedWin.listing.listingId,
    ]);

    // 2. Dealer with EXPIRED verification status and past taxCardExpiryDate.
    const expiredDealerWin = await seedWonListing({
      bidderOverrides: {
        bidderType: 'DEALER',
        verificationStatus: 'EXPIRED',
        taxCardExpiryDate: '2020-01-01',
      },
      winningPrice: '80000.00',
    });
    const expiredDealerAuth = await createAuth(expiredDealerWin.bidder.userId);
    const expiredRes = await getMyWins('', expiredDealerAuth).expect(200);
    expect(expiredRes.body.data).toHaveLength(1);
    expect(expiredRes.body.data[0].listingId).toBe(
      expiredDealerWin.listing.listingId,
    );
    expect(expiredRes.body.data[0].installments).toHaveLength(2);

    // 3. VERIFIED Dealer whose tax card date already passed (before expiry job runs).
    const lapsedDealerWin = await seedWonListing({
      bidderOverrides: {
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        taxCardExpiryDate: '2020-01-01',
      },
      winningPrice: '75000.00',
    });
    const lapsedDealerAuth = await createAuth(lapsedDealerWin.bidder.userId);
    const lapsedRes = await getMyWins('', lapsedDealerAuth).expect(200);
    expect(lapsedRes.body.data).toHaveLength(1);
    expect(lapsedRes.body.data[0].listingId).toBe(
      lapsedDealerWin.listing.listingId,
    );
  });
});
