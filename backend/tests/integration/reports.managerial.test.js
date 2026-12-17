import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createListing,
  createLot,
  createSeller,
  createSession,
} from '../helpers/factories.js';
import { createAuth } from '../helpers/payments-fixtures.js';

async function insertParticipation({
  bidderId,
  sessionId,
  registerDate,
  refundStatus,
  depositAmount,
}) {
  await pool.query(
    `INSERT INTO participates_in (bidder_id, session_id, register_date, refund_status)
     VALUES ($1, $2, $3, $4)`,
    [bidderId, sessionId, registerDate, refundStatus],
  );
  await pool.query(
    `INSERT INTO payment (
       payment_type, payment_status, amount, payment_date, bidder_id, session_id
     )
     VALUES ('DEPOSIT', 'PAID', $1, $2, $3, $4)`,
    [depositAmount, registerDate, bidderId, sessionId],
  );
}

async function insertBidRow({ bidderId, listingId, bidAmount, bidTimestamp }) {
  await pool.query(
    `INSERT INTO bid (bidder_id, listing_id, bid_amount, bid_timestamp)
     VALUES ($1, $2, $3, $4)`,
    [bidderId, listingId, bidAmount, bidTimestamp],
  );
}

async function insertInstallment({
  paymentType,
  paymentStatus,
  amount,
  paymentDate = null,
  dueDate,
  bidderId,
  listingId,
}) {
  await pool.query(
    `INSERT INTO payment (
       payment_type, payment_status, amount, payment_date, due_date, bidder_id, listing_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      paymentType,
      paymentStatus,
      amount,
      paymentDate,
      dueDate,
      bidderId,
      listingId,
    ],
  );
}

async function updateListingOutcome(
  listingId,
  {
    winnerBidderId = null,
    winningPrice = null,
    winDate = null,
    approvalStatus = null,
    approvedBySellerId = null,
    approvalDate = null,
  },
) {
  await pool.query(
    `UPDATE auction_listing
     SET winner_bidder_id = $2,
         winning_price = $3,
         win_date = $4,
         approval_status = $5,
         approved_by_seller_id = $6,
         approval_date = $7
     WHERE listing_id = $1`,
    [
      listingId,
      winnerBidderId,
      winningPrice,
      winDate,
      approvalStatus,
      approvedBySellerId,
      approvalDate,
    ],
  );
}

async function seedManagerialDataset() {
  const admin = await createAdmin();
  const seller1 = await createSeller({ accountStatus: 'ACTIVE' });
  await createSeller({ accountStatus: 'SUSPENDED' });

  const bidder1 = await createBidder({
    bidderType: 'INDIVIDUAL',
    verificationStatus: 'VERIFIED',
    accountStatus: 'ACTIVE',
  });
  const bidder2 = await createBidder({
    bidderType: 'DEALER',
    verificationStatus: 'VERIFIED',
    accountStatus: 'DEFAULTED',
  });
  const bidder3 = await createBidder({
    bidderType: 'INDIVIDUAL',
    verificationStatus: 'PENDING',
    accountStatus: 'ACTIVE',
  });
  await createBidder({
    bidderType: 'DEALER',
    verificationStatus: 'EXPIRED',
    accountStatus: 'BANNED',
  });
  await createBidder({
    bidderType: 'INDIVIDUAL',
    verificationStatus: 'REJECTED',
    accountStatus: 'ACTIVE',
  });

  // Session A: January 2026 (CLOSED, deposit 500.00, 3 participants, 4 listings)
  const sessionA = await createSession({
    sellerId: seller1.userId,
    sessionStatus: 'CLOSED',
    depositAmount: '500.00',
    startTime: '2026-01-10T10:00:00Z',
    endTime: '2026-01-10T12:00:00Z',
  });
  await insertParticipation({
    bidderId: bidder1.userId,
    sessionId: sessionA.sessionId,
    registerDate: '2026-01-09T10:00:00Z',
    refundStatus: 'REFUNDED',
    depositAmount: '500.00',
  });
  await insertParticipation({
    bidderId: bidder2.userId,
    sessionId: sessionA.sessionId,
    registerDate: '2026-01-09T11:00:00Z',
    refundStatus: 'FORFEITED',
    depositAmount: '500.00',
  });
  await insertParticipation({
    bidderId: bidder3.userId,
    sessionId: sessionA.sessionId,
    registerDate: '2026-01-09T12:00:00Z',
    refundStatus: 'ELIGIBLE',
    depositAmount: '500.00',
  });

  // A1: PAID (100.00 -> 100.01, uplift 0.01%, 2 bids)
  const lotA1 = await createLot({ lotStatus: 'SOLD' });
  const listingA1 = await createListing({
    sessionId: sessionA.sessionId,
    lotId: lotA1.lotId,
    startingPrice: '100.00',
    minBidIncrement: '0.01',
    listingStatus: 'PAID',
  });
  await updateListingOutcome(listingA1.listingId, {
    winnerBidderId: bidder1.userId,
    winningPrice: '100.01',
    winDate: '2026-01-10T12:00:00Z',
    approvalStatus: 'APPROVED',
    approvedBySellerId: seller1.userId,
    approvalDate: '2026-01-11T10:00:00Z',
  });
  await insertBidRow({
    bidderId: bidder3.userId,
    listingId: listingA1.listingId,
    bidAmount: '100.00',
    bidTimestamp: '2026-01-10T10:30:00Z',
  });
  await insertBidRow({
    bidderId: bidder1.userId,
    listingId: listingA1.listingId,
    bidAmount: '100.01',
    bidTimestamp: '2026-01-10T11:00:00Z',
  });
  await insertInstallment({
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PAID',
    amount: '30.00',
    paymentDate: '2026-01-12T10:00:00Z',
    dueDate: '2026-01-14T10:00:00Z',
    bidderId: bidder1.userId,
    listingId: listingA1.listingId,
  });
  await insertInstallment({
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PAID',
    amount: '70.01',
    paymentDate: '2026-01-13T10:00:00Z',
    dueDate: '2026-01-18T10:00:00Z',
    bidderId: bidder1.userId,
    listingId: listingA1.listingId,
  });

  // A2: DEFAULTED (200.00 -> 300.00, 3 bids, down payment FORFEITED, final OVERDUE)
  const lotA2 = await createLot({ lotStatus: 'AVAILABLE' });
  const listingA2 = await createListing({
    sessionId: sessionA.sessionId,
    lotId: lotA2.lotId,
    startingPrice: '200.00',
    minBidIncrement: '50.00',
    listingStatus: 'DEFAULTED',
  });
  await updateListingOutcome(listingA2.listingId, {
    winnerBidderId: bidder2.userId,
    winningPrice: '300.00',
    winDate: '2026-01-10T12:00:00Z',
    approvalStatus: 'APPROVED',
    approvedBySellerId: seller1.userId,
    approvalDate: '2026-01-11T10:00:00Z',
  });
  await insertBidRow({
    bidderId: bidder2.userId,
    listingId: listingA2.listingId,
    bidAmount: '200.00',
    bidTimestamp: '2026-01-10T11:05:00Z',
  });
  await insertBidRow({
    bidderId: bidder1.userId,
    listingId: listingA2.listingId,
    bidAmount: '250.00',
    bidTimestamp: '2026-01-10T11:10:00Z',
  });
  await insertBidRow({
    bidderId: bidder2.userId,
    listingId: listingA2.listingId,
    bidAmount: '300.00',
    bidTimestamp: '2026-01-10T11:15:00Z',
  });
  await insertInstallment({
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'FORFEITED',
    amount: '90.00',
    paymentDate: '2026-01-12T12:00:00Z',
    dueDate: '2026-01-14T10:00:00Z',
    bidderId: bidder2.userId,
    listingId: listingA2.listingId,
  });
  await insertInstallment({
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'OVERDUE',
    amount: '210.00',
    paymentDate: null,
    dueDate: '2026-01-18T10:00:00Z',
    bidderId: bidder2.userId,
    listingId: listingA2.listingId,
  });

  // A3: UNSOLD (0 bids)
  const lotA3 = await createLot({ lotStatus: 'AVAILABLE' });
  await createListing({
    sessionId: sessionA.sessionId,
    lotId: lotA3.lotId,
    startingPrice: '150.00',
    minBidIncrement: '10.00',
    listingStatus: 'UNSOLD',
  });

  // A4: REJECTED (1 bid)
  const lotA4 = await createLot({ lotStatus: 'AVAILABLE' });
  const listingA4 = await createListing({
    sessionId: sessionA.sessionId,
    lotId: lotA4.lotId,
    startingPrice: '100.00',
    minBidIncrement: '10.00',
    listingStatus: 'REJECTED',
  });
  await updateListingOutcome(listingA4.listingId, {
    winnerBidderId: bidder1.userId,
    winningPrice: '120.00',
    winDate: '2026-01-10T12:00:00Z',
    approvalStatus: 'REJECTED',
    approvedBySellerId: seller1.userId,
    approvalDate: '2026-01-11T11:00:00Z',
  });
  await insertBidRow({
    bidderId: bidder1.userId,
    listingId: listingA4.listingId,
    bidAmount: '120.00',
    bidTimestamp: '2026-01-10T11:20:00Z',
  });

  // Session B: March 2026 (CLOSED, deposit 1000.00, 1 participant, 3 listings)
  const sessionB = await createSession({
    sellerId: seller1.userId,
    sessionStatus: 'CLOSED',
    depositAmount: '1000.00',
    startTime: '2026-03-10T10:00:00Z',
    endTime: '2026-03-10T12:00:00Z',
  });
  await insertParticipation({
    bidderId: bidder1.userId,
    sessionId: sessionB.sessionId,
    registerDate: '2026-03-09T10:00:00Z',
    refundStatus: 'HELD',
    depositAmount: '1000.00',
  });

  // B1: PAID (200.00 -> 333.33, uplift 66.665% -> 66.67%, 4 bids)
  const lotB1 = await createLot({ lotStatus: 'SOLD' });
  const listingB1 = await createListing({
    sessionId: sessionB.sessionId,
    lotId: lotB1.lotId,
    startingPrice: '200.00',
    minBidIncrement: '10.00',
    listingStatus: 'PAID',
  });
  await updateListingOutcome(listingB1.listingId, {
    winnerBidderId: bidder1.userId,
    winningPrice: '333.33',
    winDate: '2026-03-10T12:00:00Z',
    approvalStatus: 'APPROVED',
    approvedBySellerId: seller1.userId,
    approvalDate: '2026-03-11T10:00:00Z',
  });
  for (const [amount, ts] of [
    ['200.00', '2026-03-10T11:00:00Z'],
    ['250.00', '2026-03-10T11:05:00Z'],
    ['300.00', '2026-03-10T11:10:00Z'],
    ['333.33', '2026-03-10T11:15:00Z'],
  ]) {
    await insertBidRow({
      bidderId: bidder1.userId,
      listingId: listingB1.listingId,
      bidAmount: amount,
      bidTimestamp: ts,
    });
  }
  await insertInstallment({
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PAID',
    amount: '100.00',
    paymentDate: '2026-03-12T10:00:00Z',
    dueDate: '2026-03-14T10:00:00Z',
    bidderId: bidder1.userId,
    listingId: listingB1.listingId,
  });
  await insertInstallment({
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PAID',
    amount: '233.33',
    paymentDate: '2026-03-13T10:00:00Z',
    dueDate: '2026-03-18T10:00:00Z',
    bidderId: bidder1.userId,
    listingId: listingB1.listingId,
  });

  // B2: AWAITING_FINAL_PAYMENT (2 bids, 60.00 PAID down payment, 140.00 PENDING final)
  const lotB2 = await createLot({ lotStatus: 'LISTED' });
  const listingB2 = await createListing({
    sessionId: sessionB.sessionId,
    lotId: lotB2.lotId,
    startingPrice: '100.00',
    minBidIncrement: '10.00',
    listingStatus: 'AWAITING_FINAL_PAYMENT',
  });
  await updateListingOutcome(listingB2.listingId, {
    winnerBidderId: bidder1.userId,
    winningPrice: '200.00',
    winDate: '2026-03-10T12:00:00Z',
    approvalStatus: 'APPROVED',
    approvedBySellerId: seller1.userId,
    approvalDate: '2026-03-11T10:00:00Z',
  });
  await insertBidRow({
    bidderId: bidder1.userId,
    listingId: listingB2.listingId,
    bidAmount: '150.00',
    bidTimestamp: '2026-03-10T11:30:00Z',
  });
  await insertBidRow({
    bidderId: bidder1.userId,
    listingId: listingB2.listingId,
    bidAmount: '200.00',
    bidTimestamp: '2026-03-10T11:35:00Z',
  });
  await insertInstallment({
    paymentType: 'DOWN_PAYMENT',
    paymentStatus: 'PAID',
    amount: '60.00',
    paymentDate: '2026-03-12T12:00:00Z',
    dueDate: '2026-03-14T10:00:00Z',
    bidderId: bidder1.userId,
    listingId: listingB2.listingId,
  });
  await insertInstallment({
    paymentType: 'FINAL_BALANCE',
    paymentStatus: 'PENDING',
    amount: '140.00',
    paymentDate: null,
    dueDate: '2026-03-18T10:00:00Z',
    bidderId: bidder1.userId,
    listingId: listingB2.listingId,
  });

  // B3: PENDING_APPROVAL (1 bid)
  const lotB3 = await createLot({ lotStatus: 'LISTED' });
  const listingB3 = await createListing({
    sessionId: sessionB.sessionId,
    lotId: lotB3.lotId,
    startingPrice: '100.00',
    minBidIncrement: '10.00',
    listingStatus: 'PENDING_APPROVAL',
  });
  await updateListingOutcome(listingB3.listingId, {
    winnerBidderId: bidder1.userId,
    winningPrice: '110.00',
    winDate: '2026-03-10T12:00:00Z',
    approvalStatus: 'PENDING',
  });
  await insertBidRow({
    bidderId: bidder1.userId,
    listingId: listingB3.listingId,
    bidAmount: '110.00',
    bidTimestamp: '2026-03-10T11:45:00Z',
  });

  // Session C: March 2026 (CANCELLED, deposit 1500.00, 1 participant, 1 cancelled listing)
  const sessionC = await createSession({
    sellerId: seller1.userId,
    sessionStatus: 'CANCELLED',
    depositAmount: '1500.00',
    startTime: '2026-03-20T10:00:00Z',
    endTime: '2026-03-20T12:00:00Z',
  });
  await insertParticipation({
    bidderId: bidder1.userId,
    sessionId: sessionC.sessionId,
    registerDate: '2026-03-19T10:00:00Z',
    refundStatus: 'ELIGIBLE',
    depositAmount: '1500.00',
  });
  const lotC1 = await createLot({ lotStatus: 'AVAILABLE' });
  await createListing({
    sessionId: sessionC.sessionId,
    lotId: lotC1.lotId,
    startingPrice: '500.00',
    minBidIncrement: '50.00',
    listingStatus: 'CANCELLED',
  });

  return { admin };
}

describe('GET /api/reports/managerial', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces ADMIN-only RBAC and validates query parameters', async () => {
    const admin = await createAdmin();
    const seller = await createSeller();
    const bidder = await createBidder();

    const adminAuth = await createAuth(admin.userId);
    const sellerAuth = await createAuth(seller.userId);
    const bidderAuth = await createAuth(bidder.userId);

    const unauthRes = await request(app).get('/api/reports/managerial');
    expect(unauthRes.status).toBe(401);

    const sellerRes = await request(app)
      .get('/api/reports/managerial')
      .set('Cookie', sellerAuth.cookie);
    expect(sellerRes.status).toBe(403);

    const bidderRes = await request(app)
      .get('/api/reports/managerial')
      .set('Cookie', bidderAuth.cookie);
    expect(bidderRes.status).toBe(403);

    const invertedRangeRes = await request(app)
      .get(
        '/api/reports/managerial?from=2026-06-01T00:00:00Z&to=2026-05-01T00:00:00Z',
      )
      .set('Cookie', adminAuth.cookie);
    expect(invertedRangeRes.status).toBe(400);

    const extraParamRes = await request(app)
      .get('/api/reports/managerial?unexpected=1')
      .set('Cookie', adminAuth.cookie);
    expect(extraParamRes.status).toBe(400);
  });

  it('returns graceful zero sums and null averages/rates on an empty auction database', async () => {
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);

    const res = await request(app)
      .get('/api/reports/managerial')
      .set('Cookie', adminAuth.cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      filters: { from: null, to: null },
      revenue: {
        scope: 'ALL_TIME',
        completedSalesRevenue: '0.00',
        collectedInstallmentRevenue: '0.00',
        pendingInstallmentReceivables: '0.00',
      },
      winningPrices: {
        scope: 'ALL_TIME',
        paidListingCount: 0,
        minWinningPrice: null,
        maxWinningPrice: null,
        avgWinningPrice: null,
      },
      priceUplift: {
        scope: 'ALL_TIME',
        paidListingCount: 0,
        minUpliftPercent: null,
        maxUpliftPercent: null,
        avgUpliftPercent: null,
      },
      biddingCompetitiveness: {
        scope: 'ALL_TIME',
        totalBids: 0,
        closedListingCount: 0,
        avgBidsPerClosedListing: null,
        maxBidsOnSingleListing: null,
        minBidsOnWonListing: null,
      },
      lotConversion: {
        scope: 'ALL_TIME',
        concludedCount: 0,
        paidCount: 0,
        unsoldCount: 0,
        rejectedCount: 0,
        defaultedCount: 0,
        cancelledCount: 0,
        pendingApprovalCount: 0,
        awaitingDownPaymentCount: 0,
        awaitingFinalPaymentCount: 0,
        sellThroughRatePercent: null,
        unsoldRatePercent: null,
        rejectedRatePercent: null,
        defaultedRatePercent: null,
        cancelledRatePercent: null,
      },
      defaultsAndForfeitures: {
        scope: 'ALL_TIME',
        approvedListingCount: 0,
        defaultedListingCount: 0,
        defaultRatePercent: null,
        forfeitedDownPaymentsTotal: '0.00',
        forfeitedDepositsTotal: '0.00',
        totalForfeitedFunds: '0.00',
      },
      securityDeposits: {
        scope: 'ALL_TIME_SNAPSHOT',
        heldCount: 0,
        heldTotal: '0.00',
        eligibleCount: 0,
        eligibleTotal: '0.00',
        refundedCount: 0,
        refundedTotal: '0.00',
        forfeitedCount: 0,
        forfeitedTotal: '0.00',
        minSessionDeposit: null,
        maxSessionDeposit: null,
        avgSessionDeposit: null,
      },
      usersAndVerification: {
        scope: 'ALL_TIME_SNAPSHOT',
        totalUsers: 1,
        roles: { admin: 1, seller: 0, bidder: 0 },
        bidderTypes: { individual: 0, dealer: 0 },
        verificationStatuses: {
          verified: 0,
          pending: 0,
          rejected: 0,
          expired: 0,
        },
        verificationApprovalRatePercent: null,
        accountStatuses: {
          active: 1,
          suspended: 0,
          banned: 0,
          defaulted: 0,
        },
      },
    });
  });

  it('computes exact SQL numeric statistics across all 8 managerial KPIs without join fan-out', async () => {
    const { admin } = await seedManagerialDataset();
    const adminAuth = await createAuth(admin.userId);

    const res = await request(app)
      .get('/api/reports/managerial')
      .set('Cookie', adminAuth.cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      filters: { from: null, to: null },
      revenue: {
        scope: 'ALL_TIME',
        completedSalesRevenue: '433.34',
        collectedInstallmentRevenue: '493.34',
        pendingInstallmentReceivables: '140.00',
      },
      winningPrices: {
        scope: 'ALL_TIME',
        paidListingCount: 2,
        minWinningPrice: '100.01',
        maxWinningPrice: '333.33',
        avgWinningPrice: '216.67',
      },
      priceUplift: {
        scope: 'ALL_TIME',
        paidListingCount: 2,
        minUpliftPercent: '0.01',
        maxUpliftPercent: '66.67',
        avgUpliftPercent: '33.34',
      },
      biddingCompetitiveness: {
        scope: 'ALL_TIME',
        totalBids: 13,
        closedListingCount: 7,
        avgBidsPerClosedListing: '1.86',
        maxBidsOnSingleListing: 4,
        minBidsOnWonListing: 1,
      },
      lotConversion: {
        scope: 'ALL_TIME',
        concludedCount: 6,
        paidCount: 2,
        unsoldCount: 1,
        rejectedCount: 1,
        defaultedCount: 1,
        cancelledCount: 1,
        pendingApprovalCount: 1,
        awaitingDownPaymentCount: 0,
        awaitingFinalPaymentCount: 1,
        sellThroughRatePercent: '33.33',
        unsoldRatePercent: '16.67',
        rejectedRatePercent: '16.67',
        defaultedRatePercent: '16.67',
        cancelledRatePercent: '16.67',
      },
      defaultsAndForfeitures: {
        scope: 'ALL_TIME',
        approvedListingCount: 4,
        defaultedListingCount: 1,
        defaultRatePercent: '25.00',
        forfeitedDownPaymentsTotal: '90.00',
        forfeitedDepositsTotal: '500.00',
        totalForfeitedFunds: '590.00',
      },
      securityDeposits: {
        scope: 'ALL_TIME_SNAPSHOT',
        heldCount: 1,
        heldTotal: '1000.00',
        eligibleCount: 2,
        eligibleTotal: '2000.00',
        refundedCount: 1,
        refundedTotal: '500.00',
        forfeitedCount: 1,
        forfeitedTotal: '500.00',
        minSessionDeposit: '500.00',
        maxSessionDeposit: '1500.00',
        avgSessionDeposit: '1000.00',
      },
      usersAndVerification: {
        scope: 'ALL_TIME_SNAPSHOT',
        totalUsers: 8,
        roles: { admin: 1, seller: 2, bidder: 5 },
        bidderTypes: { individual: 3, dealer: 2 },
        verificationStatuses: {
          verified: 2,
          pending: 1,
          rejected: 1,
          expired: 1,
        },
        verificationApprovalRatePercent: '40.00',
        accountStatuses: {
          active: 5,
          suspended: 1,
          banned: 1,
          defaulted: 1,
        },
      },
    });
  });

  it('filters the 6 event KPIs by from/to while preserving live snapshots for securityDeposits and usersAndVerification', async () => {
    const { admin } = await seedManagerialDataset();
    const adminAuth = await createAuth(admin.userId);

    const res = await request(app)
      .get(
        '/api/reports/managerial?from=2026-03-01T00:00:00Z&to=2026-03-31T23:59:59Z',
      )
      .set('Cookie', adminAuth.cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      filters: {
        from: '2026-03-01T00:00:00Z',
        to: '2026-03-31T23:59:59Z',
      },
      revenue: {
        scope: 'FILTERED_PERIOD',
        completedSalesRevenue: '333.33',
        collectedInstallmentRevenue: '393.33',
        pendingInstallmentReceivables: '140.00',
      },
      winningPrices: {
        scope: 'FILTERED_PERIOD',
        paidListingCount: 1,
        minWinningPrice: '333.33',
        maxWinningPrice: '333.33',
        avgWinningPrice: '333.33',
      },
      priceUplift: {
        scope: 'FILTERED_PERIOD',
        paidListingCount: 1,
        minUpliftPercent: '66.67',
        maxUpliftPercent: '66.67',
        avgUpliftPercent: '66.67',
      },
      biddingCompetitiveness: {
        scope: 'FILTERED_PERIOD',
        totalBids: 7,
        closedListingCount: 3,
        avgBidsPerClosedListing: '2.33',
        maxBidsOnSingleListing: 4,
        minBidsOnWonListing: 1,
      },
      lotConversion: {
        scope: 'FILTERED_PERIOD',
        concludedCount: 2,
        paidCount: 1,
        unsoldCount: 0,
        rejectedCount: 0,
        defaultedCount: 0,
        cancelledCount: 1,
        pendingApprovalCount: 1,
        awaitingDownPaymentCount: 0,
        awaitingFinalPaymentCount: 1,
        sellThroughRatePercent: '50.00',
        unsoldRatePercent: '0.00',
        rejectedRatePercent: '0.00',
        defaultedRatePercent: '0.00',
        cancelledRatePercent: '50.00',
      },
      defaultsAndForfeitures: {
        scope: 'FILTERED_PERIOD',
        approvedListingCount: 2,
        defaultedListingCount: 0,
        defaultRatePercent: '0.00',
        forfeitedDownPaymentsTotal: '0.00',
        forfeitedDepositsTotal: '0.00',
        totalForfeitedFunds: '0.00',
      },
      securityDeposits: {
        scope: 'ALL_TIME_SNAPSHOT',
        heldCount: 1,
        heldTotal: '1000.00',
        eligibleCount: 2,
        eligibleTotal: '2000.00',
        refundedCount: 1,
        refundedTotal: '500.00',
        forfeitedCount: 1,
        forfeitedTotal: '500.00',
        minSessionDeposit: '500.00',
        maxSessionDeposit: '1500.00',
        avgSessionDeposit: '1000.00',
      },
      usersAndVerification: {
        scope: 'ALL_TIME_SNAPSHOT',
        totalUsers: 8,
        roles: { admin: 1, seller: 2, bidder: 5 },
        bidderTypes: { individual: 3, dealer: 2 },
        verificationStatuses: {
          verified: 2,
          pending: 1,
          rejected: 1,
          expired: 1,
        },
        verificationApprovalRatePercent: '40.00',
        accountStatuses: {
          active: 5,
          suspended: 1,
          banned: 1,
          defaulted: 1,
        },
      },
    });
  });
});
