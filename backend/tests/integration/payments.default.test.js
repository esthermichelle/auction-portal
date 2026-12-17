import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import * as auditRepository from '../../src/modules/audit/audit.repository.js';
import {
  approveWinner,
  rejectWinner,
} from '../../src/modules/listings/listings.service.js';
import {
  payInstallment,
  processOverduePayment,
} from '../../src/modules/payments/payments.service.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAuth,
  expirePayment,
  findAutoDefaultAuditLogs,
  findPaymentsForListing,
  seedWonListing,
} from '../helpers/payments-fixtures.js';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await pool.end();
});

describe('processOverduePayment — core default workflows', () => {
  it('defaults an overdue 30% DOWN_PAYMENT, cancels 70%, releases lot, forfeits deposit, sets DEFAULTED keeping read-only sessions, and writes SYSTEM audit log', async () => {
    const { bidder, session, lot, listing, downPayment, finalBalance } =
      await seedWonListing({ winningPrice: '100000.00' });
    const bidderAuth = await createAuth(bidder.userId);

    await expirePayment(downPayment.paymentId);

    const result = await processOverduePayment(downPayment.paymentId);

    expect(result).toMatchObject({
      processed: true,
      paymentId: downPayment.paymentId,
      sessionId: session.sessionId,
      bidderId: bidder.userId,
      defaultedListingIds: [listing.listingId],
      releasedLotIds: [lot.lotId],
      refundStatus: 'FORFEITED',
      previousAccountStatus: 'ACTIVE',
      accountStatus: 'DEFAULTED',
    });

    const payments = await findPaymentsForListing(listing.listingId);
    expect(payments).toHaveLength(2);
    expect(
      payments.find((p) => p.payment_id === downPayment.paymentId),
    ).toMatchObject({
      payment_type: 'DOWN_PAYMENT',
      payment_status: 'OVERDUE',
    });
    expect(
      payments.find((p) => p.payment_id === finalBalance.paymentId),
    ).toMatchObject({
      payment_type: 'FINAL_BALANCE',
      payment_status: 'CANCELLED',
    });

    // Session DEPOSIT payment row stays PAID; forfeiture is tracked on participates_in.
    const {
      rows: [depositRow],
    } = await pool.query(
      `SELECT payment_status FROM payment WHERE bidder_id = $1 AND session_id = $2 AND payment_type = 'DEPOSIT'`,
      [bidder.userId, session.sessionId],
    );
    expect(depositRow.payment_status).toBe('PAID');

    const {
      rows: [listingRow],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listing.listingId],
    );
    expect(listingRow.listing_status).toBe('DEFAULTED');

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
      [bidder.userId, session.sessionId],
    );
    expect(partRow.refund_status).toBe('FORFEITED');

    const {
      rows: [userRow],
    } = await pool.query(
      'SELECT account_status FROM users WHERE user_id = $1',
      [bidder.userId],
    );
    expect(userRow.account_status).toBe('DEFAULTED');

    // Audit log + user_log recorded atomically under SYSTEM.
    const logs = await findAutoDefaultAuditLogs(bidder.userId);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      log_type: 'USER',
      actor_type: 'SYSTEM',
      action_type: 'AUTO_DEFAULT_BIDDER',
      admin_id: null,
      target_user_id: bidder.userId,
      previous_account_status: 'ACTIVE',
      new_account_status: 'DEFAULTED',
    });
    expect(logs[0].action_description).toContain(session.sessionId);
    expect(logs[0].action_description).toContain(listing.listingId);
    expect(logs[0].action_description).toContain(downPayment.paymentId);

    // Existing login session is preserved for read-only endpoints including defaultReason.
    const profileRes = await request(app)
      .get('/api/users/me')
      .set('Cookie', bidderAuth.cookie)
      .expect(200);
    expect(profileRes.body.user.accountStatus).toBe('DEFAULTED');
    expect(profileRes.body.user.defaultReason).toBe(logs[0].action_description);

    await request(app)
      .get('/api/users/me/payments')
      .set('Cookie', bidderAuth.cookie)
      .expect(200);

    // Self-service mutations remain blocked (403).
    await request(app)
      .post(`/api/payments/${finalBalance.paymentId}/pay`)
      .set('Cookie', bidderAuth.cookie)
      .set('X-CSRF-Token', bidderAuth.csrfToken)
      .expect(403);
  });

  it('defaults an overdue 70% FINAL_BALANCE and forfeits the already-paid 30% DOWN_PAYMENT while preserving its payment metadata', async () => {
    const { bidder, session, lot, listing, downPayment, finalBalance } =
      await seedWonListing({ winningPrice: '200000.00' });

    const { payment: paidDown } = await payInstallment(
      bidder.userId,
      downPayment.paymentId,
    );
    await expirePayment(finalBalance.paymentId);

    const result = await processOverduePayment(finalBalance.paymentId);
    expect(result).toMatchObject({
      processed: true,
      paymentId: finalBalance.paymentId,
      defaultedListingIds: [listing.listingId],
      releasedLotIds: [lot.lotId],
      refundStatus: 'FORFEITED',
      accountStatus: 'DEFAULTED',
    });

    const payments = await findPaymentsForListing(listing.listingId);
    const downRow = payments.find(
      (p) => p.payment_id === downPayment.paymentId,
    );
    const finalRow = payments.find(
      (p) => p.payment_id === finalBalance.paymentId,
    );

    expect(downRow).toMatchObject({
      payment_status: 'FORFEITED',
      transaction_reference: paidDown.transactionReference,
      amount: '60000.00',
    });
    expect(downRow.payment_date).toBeTruthy();
    expect(finalRow).toMatchObject({
      payment_status: 'OVERDUE',
      amount: '140000.00',
    });

    const {
      rows: [listingRow],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listing.listingId],
    );
    expect(listingRow.listing_status).toBe('DEFAULTED');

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
      [bidder.userId, session.sessionId],
    );
    expect(partRow.refund_status).toBe('FORFEITED');
  });

  it('cascades default across unsettled same-session lots while preserving PAID lots, PENDING_APPROVAL lots, and separate sessions', async () => {
    // Lot A: already PAID in Session 1.
    const lotA = await seedWonListing({ winningPrice: '50000.00' });
    await payInstallment(lotA.bidder.userId, lotA.downPayment.paymentId);
    await payInstallment(lotA.bidder.userId, lotA.finalBalance.paymentId);

    // Lot B (target): AWAITING_DOWN_PAYMENT with overdue 30% in Session 1.
    const lotB = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '60000.00',
      register: false,
    });

    // Lot C (cascaded): AWAITING_FINAL_PAYMENT (30% paid, 70% not yet due) in Session 1.
    const lotC = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '80000.00',
      register: false,
    });
    await payInstallment(lotA.bidder.userId, lotC.downPayment.paymentId);

    // Lot D (cascaded): AWAITING_DOWN_PAYMENT (neither due yet) in Session 1.
    const lotD = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '40000.00',
      register: false,
    });

    // Lot E: PENDING_APPROVAL in Session 1 (untouched; approveWinner must 409, rejectWinner frees lot).
    const lotE = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '70000.00',
      register: false,
      approve: false,
    });

    // Separate Session 2 for the same bidder: 100% untouched.
    const session2Lot = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      winningPrice: '90000.00',
      register: true,
    });

    // Note: Lot A settled earlier while B/C/D/E didn't exist yet, so reset Session 1 deposit
    // back to HELD as it would be when multiple lots were won together in the same session.
    await pool.query(
      `UPDATE participates_in SET refund_status = 'HELD' WHERE bidder_id = $1 AND session_id = $2`,
      [lotA.bidder.userId, lotA.session.sessionId],
    );

    await expirePayment(lotB.downPayment.paymentId);

    const result = await processOverduePayment(lotB.downPayment.paymentId);
    expect(result.processed).toBe(true);
    expect(result.defaultedListingIds).toEqual(
      [
        lotB.listing.listingId,
        lotC.listing.listingId,
        lotD.listing.listingId,
      ].sort((a, b) => Number(BigInt(a) - BigInt(b))),
    );
    expect(result.releasedLotIds).toEqual(
      [lotB.lot.lotId, lotC.lot.lotId, lotD.lot.lotId].sort((a, b) =>
        Number(BigInt(a) - BigInt(b)),
      ),
    );

    // Lot A (PAID) is 100% untouched.
    const lotAPayments = await findPaymentsForListing(lotA.listing.listingId);
    expect(lotAPayments.map((p) => p.payment_status)).toEqual(['PAID', 'PAID']);
    const {
      rows: [lotAState],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = $1`,
      [lotA.listing.listingId],
    );
    expect(lotAState).toEqual({ listing_status: 'PAID', lot_status: 'SOLD' });

    // Lot B (target): 30% OVERDUE, 70% CANCELLED, listing DEFAULTED, lot AVAILABLE.
    const lotBPayments = await findPaymentsForListing(lotB.listing.listingId);
    expect(lotBPayments.map((p) => [p.payment_type, p.payment_status])).toEqual(
      [
        ['DOWN_PAYMENT', 'OVERDUE'],
        ['FINAL_BALANCE', 'CANCELLED'],
      ],
    );

    // Lot C (cascaded AWAITING_FINAL_PAYMENT): 30% FORFEITED, 70% CANCELLED.
    const lotCPayments = await findPaymentsForListing(lotC.listing.listingId);
    expect(lotCPayments.map((p) => [p.payment_type, p.payment_status])).toEqual(
      [
        ['DOWN_PAYMENT', 'FORFEITED'],
        ['FINAL_BALANCE', 'CANCELLED'],
      ],
    );

    // Lot D (cascaded AWAITING_DOWN_PAYMENT): both CANCELLED.
    const lotDPayments = await findPaymentsForListing(lotD.listing.listingId);
    expect(lotDPayments.map((p) => [p.payment_type, p.payment_status])).toEqual(
      [
        ['DOWN_PAYMENT', 'CANCELLED'],
        ['FINAL_BALANCE', 'CANCELLED'],
      ],
    );

    // Lots B, C, D are all DEFAULTED / AVAILABLE.
    const { rows: cascadedRows } = await pool.query(
      `SELECT al.listing_id, al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = ANY($1::bigint[])`,
      [
        [
          lotB.listing.listingId,
          lotC.listing.listingId,
          lotD.listing.listingId,
        ],
      ],
    );
    for (const row of cascadedRows) {
      expect(row.listing_status).toBe('DEFAULTED');
      expect(row.lot_status).toBe('AVAILABLE');
    }

    // Lot E stays PENDING_APPROVAL / LISTED; Seller cannot approve (409), can reject to free lot.
    const {
      rows: [lotEState],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = $1`,
      [lotE.listing.listingId],
    );
    expect(lotEState).toEqual({
      listing_status: 'PENDING_APPROVAL',
      lot_status: 'LISTED',
    });

    await expect(
      approveWinner(lotA.seller.userId, lotE.listing.listingId),
    ).rejects.toMatchObject({ statusCode: 409 });

    await rejectWinner(lotA.seller.userId, lotE.listing.listingId);
    const {
      rows: [lotEAfterReject],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = $1`,
      [lotE.listing.listingId],
    );
    expect(lotEAfterReject).toEqual({
      listing_status: 'REJECTED',
      lot_status: 'AVAILABLE',
    });

    // Session 1 deposit stays FORFEITED even after rejecting Lot E.
    const {
      rows: [s1Part],
    } = await pool.query(
      'SELECT refund_status FROM participates_in WHERE bidder_id = $1 AND session_id = $2',
      [lotA.bidder.userId, lotA.session.sessionId],
    );
    expect(s1Part.refund_status).toBe('FORFEITED');

    // Separate Session 2 is 100% untouched.
    const {
      rows: [s2State],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status, p.refund_status
       FROM auction_listing al
       JOIN lot l ON l.lot_id = al.lot_id
       JOIN participates_in p ON p.session_id = al.session_id AND p.bidder_id = al.winner_bidder_id
       WHERE al.listing_id = $1`,
      [session2Lot.listing.listingId],
    );
    expect(s2State).toEqual({
      listing_status: 'AWAITING_DOWN_PAYMENT',
      lot_status: 'LISTED',
      refund_status: 'HELD',
    });
    const s2Payments = await findPaymentsForListing(
      session2Lot.listing.listingId,
    );
    expect(s2Payments.map((p) => p.payment_status)).toEqual([
      'PENDING',
      'PENDING',
    ]);
  });

  it('does not downgrade SUSPENDED or BANNED accounts to DEFAULTED while still defaulting their overdue lots and logging the preserved status', async () => {
    for (const preservedStatus of ['SUSPENDED', 'BANNED']) {
      await resetDatabase();
      const { bidder, session, lot, listing, downPayment } =
        await seedWonListing({ winningPrice: '50000.00' });

      await pool.query(
        'UPDATE users SET account_status = $2 WHERE user_id = $1',
        [bidder.userId, preservedStatus],
      );
      await expirePayment(downPayment.paymentId);

      const result = await processOverduePayment(downPayment.paymentId);
      expect(result).toMatchObject({
        processed: true,
        previousAccountStatus: preservedStatus,
        accountStatus: preservedStatus,
        refundStatus: 'FORFEITED',
      });

      const {
        rows: [userRow],
      } = await pool.query(
        'SELECT account_status FROM users WHERE user_id = $1',
        [bidder.userId],
      );
      expect(userRow.account_status).toBe(preservedStatus);

      const {
        rows: [listingRow],
      } = await pool.query(
        'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
        [listing.listingId],
      );
      expect(listingRow.listing_status).toBe('DEFAULTED');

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
        [bidder.userId, session.sessionId],
      );
      expect(partRow.refund_status).toBe('FORFEITED');

      const logs = await findAutoDefaultAuditLogs(bidder.userId);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        previous_account_status: preservedStatus,
        new_account_status: preservedStatus,
      });
    }
  });
});

describe('processOverduePayment — idempotency, validation, and rollback atomicity', () => {
  it('returns { processed: false } with zero extra audit logs on a second run, non-overdue payment, or already-PAID payment', async () => {
    const { bidder, downPayment, finalBalance } = await seedWonListing();

    // Non-overdue payment -> no-op.
    const notDueResult = await processOverduePayment(downPayment.paymentId);
    expect(notDueResult).toEqual({ processed: false });
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(0);

    // Already-PAID payment -> no-op even if due_date is backdated afterward.
    await payInstallment(bidder.userId, downPayment.paymentId);
    await expirePayment(downPayment.paymentId);
    const paidResult = await processOverduePayment(downPayment.paymentId);
    expect(paidResult).toEqual({ processed: false });
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(0);

    // Expire final balance, default once, then run a second time -> idempotent no-op.
    await expirePayment(finalBalance.paymentId);
    const firstDefault = await processOverduePayment(finalBalance.paymentId);
    expect(firstDefault.processed).toBe(true);

    const secondDefault = await processOverduePayment(finalBalance.paymentId);
    expect(secondDefault).toEqual({ processed: false });
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(1);
  });

  it('rejects missing paymentId with 404 and DEPOSIT payments with 400', async () => {
    const { bidder, session } = await seedWonListing();

    await expect(processOverduePayment('999999999')).rejects.toMatchObject({
      statusCode: 404,
    });

    const {
      rows: [depositRow],
    } = await pool.query(
      `SELECT payment_id FROM payment WHERE bidder_id = $1 AND session_id = $2 AND payment_type = 'DEPOSIT'`,
      [bidder.userId, session.sessionId],
    );

    await expect(
      processOverduePayment(depositRow.payment_id),
    ).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('rolls back all payment, listing, lot, participation, and user updates if the AUDIT_LOG write fails', async () => {
    const { bidder, listing, downPayment } = await seedWonListing();
    await expirePayment(downPayment.paymentId);

    vi.spyOn(auditRepository, 'insertUserAuditLog').mockRejectedValueOnce(
      new Error('simulated audit write failure'),
    );

    await expect(processOverduePayment(downPayment.paymentId)).rejects.toThrow(
      'simulated audit write failure',
    );

    // Every single table must remain in its pre-default state.
    const payments = await findPaymentsForListing(listing.listingId);
    expect(payments.map((p) => p.payment_status)).toEqual([
      'PENDING',
      'PENDING',
    ]);

    const {
      rows: [state],
    } = await pool.query(
      `SELECT
         al.listing_status,
         l.lot_status,
         p.refund_status,
         u.account_status
       FROM auction_listing al
       JOIN lot l ON l.lot_id = al.lot_id
       JOIN participates_in p ON p.session_id = al.session_id AND p.bidder_id = al.winner_bidder_id
       JOIN users u ON u.user_id = al.winner_bidder_id
       WHERE al.listing_id = $1`,
      [listing.listingId],
    );
    expect(state).toEqual({
      listing_status: 'AWAITING_DOWN_PAYMENT',
      lot_status: 'LISTED',
      refund_status: 'HELD',
      account_status: 'ACTIVE',
    });
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(0);
  });
});
