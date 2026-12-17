import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { approveWinner } from '../../src/modules/listings/listings.service.js';
import {
  payInstallment,
  processOverduePayment,
} from '../../src/modules/payments/payments.service.js';
import { resetDatabase } from '../helpers/db.js';
import {
  expirePayment,
  findAutoDefaultAuditLogs,
  findPaymentsForListing,
  seedWonListing,
} from '../helpers/payments-fixtures.js';

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe('processOverduePayment — concurrency & deadlock safety', () => {
  it('serializes a concurrent race between payInstallment and processOverduePayment on the same overdue payment', async () => {
    const { bidder, listing, downPayment, finalBalance } =
      await seedWonListing();
    await expirePayment(downPayment.paymentId);

    const [payOutcome, defaultOutcome] = await Promise.allSettled([
      payInstallment(bidder.userId, downPayment.paymentId),
      processOverduePayment(downPayment.paymentId),
    ]);

    expect(defaultOutcome.status).toBe('fulfilled');
    expect(defaultOutcome.value.processed).toBe(true);

    // 409 if payInstallment locked first (hit isExpired), or 403 if default locked first (flipped account to DEFAULTED).
    expect(payOutcome.status).toBe('rejected');
    expect([403, 409]).toContain(payOutcome.reason.statusCode);

    const payments = await findPaymentsForListing(listing.listingId);
    expect(
      payments.find((p) => p.payment_id === downPayment.paymentId)
        .payment_status,
    ).toBe('OVERDUE');
    expect(
      payments.find((p) => p.payment_id === finalBalance.paymentId)
        .payment_status,
    ).toBe('CANCELLED');

    const {
      rows: [state],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status, p.refund_status, u.account_status
       FROM auction_listing al
       JOIN lot l ON l.lot_id = al.lot_id
       JOIN participates_in p ON p.session_id = al.session_id AND p.bidder_id = al.winner_bidder_id
       JOIN users u ON u.user_id = al.winner_bidder_id
       WHERE al.listing_id = $1`,
      [listing.listingId],
    );
    expect(state).toEqual({
      listing_status: 'DEFAULTED',
      lot_status: 'AVAILABLE',
      refund_status: 'FORFEITED',
      account_status: 'DEFAULTED',
    });
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(1);
  });

  it('serializes a concurrent race between payInstallment and processOverduePayment on a non-overdue payment', async () => {
    const { bidder, listing, downPayment } = await seedWonListing();

    const [payResult, defaultResult] = await Promise.all([
      payInstallment(bidder.userId, downPayment.paymentId),
      processOverduePayment(downPayment.paymentId),
    ]);

    expect(payResult.payment.paymentStatus).toBe('PAID');
    expect(payResult.listing.listingStatus).toBe('AWAITING_FINAL_PAYMENT');
    expect(defaultResult).toEqual({ processed: false });

    const {
      rows: [listingRow],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listing.listingId],
    );
    expect(listingRow.listing_status).toBe('AWAITING_FINAL_PAYMENT');
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(0);
  });

  it('allows only one worker to process duplicate concurrent processOverduePayment calls on the same payment', async () => {
    const { bidder, downPayment } = await seedWonListing();
    await expirePayment(downPayment.paymentId);

    const results = await Promise.all([
      processOverduePayment(downPayment.paymentId),
      processOverduePayment(downPayment.paymentId),
    ]);

    expect(results.map((r) => r.processed).sort()).toEqual([false, true]);
    expect(await findAutoDefaultAuditLogs(bidder.userId)).toHaveLength(1);
  });

  it('avoids deadlocks and writes a single audit log when two overdue lots in the same session are processed concurrently', async () => {
    const lot1 = await seedWonListing({ winningPrice: '50000.00' });
    const lot2 = await seedWonListing({
      seller: lot1.seller,
      bidder: lot1.bidder,
      session: lot1.session,
      winningPrice: '75000.00',
      register: false,
    });

    await expirePayment(lot1.downPayment.paymentId);
    await expirePayment(lot2.downPayment.paymentId);

    const results = await Promise.all([
      processOverduePayment(lot1.downPayment.paymentId),
      processOverduePayment(lot2.downPayment.paymentId),
    ]);

    expect(results.map((r) => r.processed).sort()).toEqual([false, true]);
    expect(await findAutoDefaultAuditLogs(lot1.bidder.userId)).toHaveLength(1);

    const { rows: listings } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = ANY($1::bigint[])`,
      [[lot1.listing.listingId, lot2.listing.listingId]],
    );
    expect(listings).toEqual([
      { listing_status: 'DEFAULTED', lot_status: 'AVAILABLE' },
      { listing_status: 'DEFAULTED', lot_status: 'AVAILABLE' },
    ]);

    // Exactly one of the two overdue down payments became OVERDUE and the other was CANCELLED via cascade.
    const allPayments = [
      ...(await findPaymentsForListing(lot1.listing.listingId)),
      ...(await findPaymentsForListing(lot2.listing.listingId)),
    ];
    expect(
      allPayments.filter((p) => p.payment_status === 'OVERDUE'),
    ).toHaveLength(1);
    expect(
      allPayments.filter((p) => p.payment_status === 'CANCELLED'),
    ).toHaveLength(3);
  });

  it('preserves strict serializability without deadlocks when payInstallment on Lot B races processOverduePayment on Lot A in the same session', async () => {
    const lotA = await seedWonListing({ winningPrice: '50000.00' });
    const lotB = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '80000.00',
      register: false,
    });

    // Lot B already has its 30% paid and is about to settle 70% while Lot A's 30% is overdue.
    await payInstallment(lotA.bidder.userId, lotB.downPayment.paymentId);
    await expirePayment(lotA.downPayment.paymentId);

    const [payBOutcome, defaultAOutcome] = await Promise.allSettled([
      payInstallment(lotA.bidder.userId, lotB.finalBalance.paymentId),
      processOverduePayment(lotA.downPayment.paymentId),
    ]);

    expect(defaultAOutcome.status).toBe('fulfilled');
    expect(defaultAOutcome.value.processed).toBe(true);

    const {
      rows: [stateA],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = $1`,
      [lotA.listing.listingId],
    );
    const {
      rows: [stateB],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = $1`,
      [lotB.listing.listingId],
    );
    const {
      rows: [partAndUser],
    } = await pool.query(
      `SELECT p.refund_status, u.account_status
       FROM participates_in p JOIN users u ON u.user_id = p.bidder_id
       WHERE p.bidder_id = $1 AND p.session_id = $2`,
      [lotA.bidder.userId, lotA.session.sessionId],
    );

    expect(stateA).toEqual({
      listing_status: 'DEFAULTED',
      lot_status: 'AVAILABLE',
    });
    expect(partAndUser).toEqual({
      refund_status: 'FORFEITED',
      account_status: 'DEFAULTED',
    });

    if (payBOutcome.status === 'fulfilled') {
      // Serialized as: payInstallment(B) committed first -> Lot B stays PAID/SOLD.
      expect(stateB).toEqual({ listing_status: 'PAID', lot_status: 'SOLD' });
      const lotBPayments = await findPaymentsForListing(lotB.listing.listingId);
      expect(lotBPayments.map((p) => p.payment_status)).toEqual([
        'PAID',
        'PAID',
      ]);
    } else {
      // Serialized as: processOverduePayment(A) committed first -> Lot B cascaded to DEFAULTED.
      expect([403, 409]).toContain(payBOutcome.reason.statusCode);
      expect(stateB).toEqual({
        listing_status: 'DEFAULTED',
        lot_status: 'AVAILABLE',
      });
      const lotBPayments = await findPaymentsForListing(lotB.listing.listingId);
      expect(
        lotBPayments.map((p) => [p.payment_type, p.payment_status]),
      ).toEqual([
        ['DOWN_PAYMENT', 'FORFEITED'],
        ['FINAL_BALANCE', 'CANCELLED'],
      ]);
    }
  });

  it('prevents a newly approved listing from being stranded when approveWinner on Lot B races processOverduePayment on Lot A', async () => {
    const lotA = await seedWonListing({ winningPrice: '50000.00' });
    const lotB = await seedWonListing({
      seller: lotA.seller,
      bidder: lotA.bidder,
      session: lotA.session,
      winningPrice: '60000.00',
      register: false,
      approve: false,
    });

    await expirePayment(lotA.downPayment.paymentId);

    const [approveBOutcome, defaultAOutcome] = await Promise.allSettled([
      approveWinner(lotA.seller.userId, lotB.listing.listingId),
      processOverduePayment(lotA.downPayment.paymentId),
    ]);

    expect(defaultAOutcome.status).toBe('fulfilled');
    expect(defaultAOutcome.value.processed).toBe(true);

    const {
      rows: [stateB],
    } = await pool.query(
      `SELECT al.listing_status, l.lot_status
       FROM auction_listing al JOIN lot l ON l.lot_id = al.lot_id
       WHERE al.listing_id = $1`,
      [lotB.listing.listingId],
    );
    const lotBPayments = await findPaymentsForListing(lotB.listing.listingId);

    if (approveBOutcome.status === 'fulfilled') {
      // approveWinner committed first -> processOverduePayment must have seen it and cascaded it cleanly.
      expect(stateB).toEqual({
        listing_status: 'DEFAULTED',
        lot_status: 'AVAILABLE',
      });
      expect(lotBPayments.map((p) => p.payment_status)).toEqual([
        'CANCELLED',
        'CANCELLED',
      ]);
    } else {
      // processOverduePayment committed first -> approveWinner rejected with 409 and Lot B stays PENDING_APPROVAL.
      expect(approveBOutcome.reason.statusCode).toBe(409);
      expect(stateB).toEqual({
        listing_status: 'PENDING_APPROVAL',
        lot_status: 'LISTED',
      });
      expect(lotBPayments).toHaveLength(0);
    }
  });
});
