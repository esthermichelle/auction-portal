import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { registerBidder } from '../helpers/bids-fixtures.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createSeller,
  createSession,
} from '../helpers/factories.js';
import { createAuth } from '../helpers/payments-fixtures.js';

function getSessionParticipations(sessionId, queryString, auth) {
  const suffix = queryString ? `?${queryString}` : '';
  const req = request(app).get(
    `/api/sessions/${sessionId}/participations${suffix}`,
  );
  return auth ? req.set('Cookie', auth.cookie) : req;
}

describe('GET /api/sessions/:sessionId/participations (Admin Deposit Refunds View)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces authentication (401) and ADMIN RBAC (403)', async () => {
    const seller = await createSeller();
    const bidder = await createBidder();
    const session = await createSession({
      sellerId: seller.userId,
      sessionStatus: 'CLOSED',
    });

    const sellerAuth = await createAuth(seller.userId);
    const bidderAuth = await createAuth(bidder.userId);

    await getSessionParticipations(session.sessionId, '').expect(401);
    await getSessionParticipations(session.sessionId, '', sellerAuth).expect(
      403,
    );
    await getSessionParticipations(session.sessionId, '', bidderAuth).expect(
      403,
    );
  });

  it('validates params and query strictly (400) and returns 404 for missing sessions', async () => {
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);
    const session = await createSession({ sessionStatus: 'CLOSED' });

    await getSessionParticipations('abc', '', adminAuth).expect(400);
    await getSessionParticipations('0', '', adminAuth).expect(400);
    await getSessionParticipations(
      '9223372036854775808',
      '',
      adminAuth,
    ).expect(400);
    await getSessionParticipations(
      session.sessionId,
      'refundStatus=INVALID',
      adminAuth,
    ).expect(400);
    await getSessionParticipations(
      session.sessionId,
      'limit=101',
      adminAuth,
    ).expect(400);
    await getSessionParticipations(
      session.sessionId,
      'extra=1',
      adminAuth,
    ).expect(400);

    const missing = await getSessionParticipations(
      '999999999',
      '',
      adminAuth,
    ).expect(404);
    expect(missing.body).toEqual({ error: 'Auction session not found' });
  });

  it('returns session participations with bidder subtype info, payment (or null), and no password', async () => {
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);
    const session = await createSession({
      sessionStatus: 'CLOSED',
      depositAmount: '7500.00',
    });
    const otherSession = await createSession({
      sessionStatus: 'CLOSED',
      depositAmount: '5000.00',
    });

    const individual = await createBidder({
      email: 'ind.part@example.test',
      username: 'ind_part',
      bidderType: 'INDIVIDUAL',
      accountStatus: 'ACTIVE',
      fname: 'Hossam',
      lname: 'Tarek',
    });
    const dealer = await createBidder({
      email: 'dealer.part@example.test',
      username: 'dealer_part',
      bidderType: 'DEALER',
      accountStatus: 'DEFAULTED',
      companyName: 'Red Sea Fleet LLC',
    });
    const noPaymentBidder = await createBidder({
      email: 'nopay.part@example.test',
      username: 'nopay_part',
      bidderType: 'INDIVIDUAL',
      accountStatus: 'ACTIVE',
      fname: 'Nour',
      lname: 'Adel',
    });
    const otherBidder = await createBidder();

    await registerBidder(individual.userId, session.sessionId, {
      refundStatus: 'ELIGIBLE',
      depositAmount: '7500.00',
    });
    await pool.query(
      `UPDATE payment
       SET transaction_reference = 'SIM-DEP-IND-1'
       WHERE bidder_id = $1 AND session_id = $2 AND payment_type = 'DEPOSIT'`,
      [individual.userId, session.sessionId],
    );

    await registerBidder(dealer.userId, session.sessionId, {
      refundStatus: 'FORFEITED',
      depositAmount: '7500.00',
    });
    await pool.query(
      `UPDATE payment
       SET transaction_reference = 'SIM-DEP-DEALER-1'
       WHERE bidder_id = $1 AND session_id = $2 AND payment_type = 'DEPOSIT'`,
      [dealer.userId, session.sessionId],
    );

    await registerBidder(noPaymentBidder.userId, session.sessionId, {
      refundStatus: 'HELD',
      withPayment: false,
    });

    // Unrelated session participation must not appear.
    await registerBidder(otherBidder.userId, otherSession.sessionId, {
      refundStatus: 'ELIGIBLE',
      depositAmount: '5000.00',
    });

    // Set deterministic register_date values (individual and dealer tie on timestamp -> bidder_id DESC).
    await pool.query(
      `UPDATE participates_in
       SET register_date = '2026-01-01T09:00:00.000Z'
       WHERE session_id = $1 AND bidder_id = $2`,
      [session.sessionId, noPaymentBidder.userId],
    );
    await pool.query(
      `UPDATE participates_in
       SET register_date = '2026-01-02T09:00:00.000Z'
       WHERE session_id = $1 AND bidder_id = ANY($2::bigint[])`,
      [session.sessionId, [individual.userId, dealer.userId]],
    );

    const res = await getSessionParticipations(
      session.sessionId,
      '',
      adminAuth,
    ).expect(200);

    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 3,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });

    expect(res.body.data.map((row) => row.bidderId)).toEqual([
      dealer.userId,
      individual.userId,
      noPaymentBidder.userId,
    ]);

    // Dealer row: companyName present, fname/lname omitted, payment present.
    expect(res.body.data[0]).toEqual({
      bidderId: dealer.userId,
      sessionId: session.sessionId,
      registerDate: '2026-01-02T09:00:00.000Z',
      refundStatus: 'FORFEITED',
      bidder: {
        email: 'dealer.part@example.test',
        username: 'dealer_part',
        bidderType: 'DEALER',
        accountStatus: 'DEFAULTED',
        companyName: 'Red Sea Fleet LLC',
      },
      payment: {
        paymentId: expect.any(String),
        amount: '7500.00',
        paymentStatus: 'PAID',
        paymentDate: expect.any(String),
        transactionReference: 'SIM-DEP-DEALER-1',
      },
    });
    expect('password' in res.body.data[0].bidder).toBe(false);
    expect('fname' in res.body.data[0].bidder).toBe(false);

    // Individual row: fname/lname present, companyName omitted, payment present.
    expect(res.body.data[1]).toEqual({
      bidderId: individual.userId,
      sessionId: session.sessionId,
      registerDate: '2026-01-02T09:00:00.000Z',
      refundStatus: 'ELIGIBLE',
      bidder: {
        email: 'ind.part@example.test',
        username: 'ind_part',
        bidderType: 'INDIVIDUAL',
        accountStatus: 'ACTIVE',
        fname: 'Hossam',
        lname: 'Tarek',
      },
      payment: {
        paymentId: expect.any(String),
        amount: '7500.00',
        paymentStatus: 'PAID',
        paymentDate: expect.any(String),
        transactionReference: 'SIM-DEP-IND-1',
      },
    });
    expect('companyName' in res.body.data[1].bidder).toBe(false);

    // Row without PAID deposit returns payment: null.
    expect(res.body.data[2]).toEqual({
      bidderId: noPaymentBidder.userId,
      sessionId: session.sessionId,
      registerDate: '2026-01-01T09:00:00.000Z',
      refundStatus: 'HELD',
      bidder: {
        email: 'nopay.part@example.test',
        username: 'nopay_part',
        bidderType: 'INDIVIDUAL',
        accountStatus: 'ACTIVE',
        fname: 'Nour',
        lname: 'Adel',
      },
      payment: null,
    });
  });

  it('filters by refundStatus and paginates properly including empty pages and empty sessions', async () => {
    const admin = await createAdmin();
    const adminAuth = await createAuth(admin.userId);
    const session = await createSession({ sessionStatus: 'CLOSED' });
    const emptySession = await createSession({ sessionStatus: 'SCHEDULED' });

    const b1 = await createBidder();
    const b2 = await createBidder();
    const b3 = await createBidder();
    const b4 = await createBidder();

    await registerBidder(b1.userId, session.sessionId, {
      refundStatus: 'ELIGIBLE',
    });
    await registerBidder(b2.userId, session.sessionId, {
      refundStatus: 'ELIGIBLE',
    });
    await registerBidder(b3.userId, session.sessionId, {
      refundStatus: 'REFUNDED',
    });
    await registerBidder(b4.userId, session.sessionId, {
      refundStatus: 'HELD',
    });

    await pool.query(
      `UPDATE participates_in SET register_date = '2026-01-01T10:00:00.000Z' WHERE bidder_id = $1 AND session_id = $2`,
      [b1.userId, session.sessionId],
    );
    await pool.query(
      `UPDATE participates_in SET register_date = '2026-01-02T10:00:00.000Z' WHERE bidder_id = $1 AND session_id = $2`,
      [b2.userId, session.sessionId],
    );

    const eligiblePage1 = await getSessionParticipations(
      session.sessionId,
      'refundStatus=ELIGIBLE&page=1&limit=1',
      adminAuth,
    ).expect(200);
    expect(eligiblePage1.body.data.map((r) => r.bidderId)).toEqual([b2.userId]);
    expect(eligiblePage1.body.pagination).toEqual({
      page: 1,
      limit: 1,
      totalItems: 2,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const eligiblePage2 = await getSessionParticipations(
      session.sessionId,
      'refundStatus=ELIGIBLE&page=2&limit=1',
      adminAuth,
    ).expect(200);
    expect(eligiblePage2.body.data.map((r) => r.bidderId)).toEqual([b1.userId]);
    expect(eligiblePage2.body.pagination).toEqual({
      page: 2,
      limit: 1,
      totalItems: 2,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
    });

    const pastEnd = await getSessionParticipations(
      session.sessionId,
      'refundStatus=ELIGIBLE&page=4&limit=1',
      adminAuth,
    ).expect(200);
    expect(pastEnd.body.data).toEqual([]);
    expect(pastEnd.body.pagination).toEqual({
      page: 4,
      limit: 1,
      totalItems: 2,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
    });

    const forfeited = await getSessionParticipations(
      session.sessionId,
      'refundStatus=FORFEITED',
      adminAuth,
    ).expect(200);
    expect(forfeited.body.data).toEqual([]);
    expect(forfeited.body.pagination.totalItems).toBe(0);

    const emptyRes = await getSessionParticipations(
      emptySession.sessionId,
      '',
      adminAuth,
    ).expect(200);
    expect(emptyRes.body.data).toEqual([]);
    expect(emptyRes.body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    });
  });
});
