import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { pool } from '../../src/db/pool.js';
import { placeBid } from '../../src/modules/bids/bids.service.js';
import { resetDatabase } from '../helpers/db.js';
import { createAdmin, createBidder } from '../helpers/factories.js';
import { cancelAuctionSession } from '../../src/modules/sessions/sessions.service.js';

import {
  createLiveAuction,
  createRegisteredBidder,
  insertBid,
  countBids,
  getCurrentBid,
} from '../helpers/bids-fixtures.js';

describe('Bidding service and database integration', () => {
  let auction;
  let bidder;

  beforeEach(async () => {
    await resetDatabase();

    auction = await createLiveAuction();

    bidder = await createRegisteredBidder(
      auction.sessionId,
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  function bid(amount) {
    return insertBid(
      bidder.userId,
      auction.listingId,
      amount,
    );
  }

  // ========================================
  // 1. Bid amount rules
  // ========================================

  it('accepts the first bid at the starting price', async () => {
    const result = await bid('10000.00');

    expect(result.bidAmount).toBe('10000.00');
    expect(await countBids(auction.listingId)).toBe(1);
  });

  it('rejects a bid below the starting price', async () => {
    await expect(
      bid('9999.99'),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Bid amount is below the required minimum',
    });

    expect(await countBids(auction.listingId)).toBe(0);
  });

  it('accepts a subsequent bid at the minimum increment', async () => {
    await bid('10000.00');

    const result = await bid('10500.00');

    expect(result.bidAmount).toBe('10500.00');
    expect(await countBids(auction.listingId)).toBe(2);
  });

  it.each([
    '9999.99',
    '10000.00',
    '10499.99',
  ])('rejects invalid subsequent bid %s', async (amount) => {
    await bid('10000.00');

    await expect(
      bid(amount),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Bid amount is below the required minimum',
    });

    expect(await countBids(auction.listingId)).toBe(1);
  });

  it.each([
    '0',
    '-100',
    'NaN',
  ])('rejects invalid numeric amount %s', async (amount) => {
    await expect(
      bid(amount),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Invalid bid amount or confirmation',
    });

    expect(await countBids(auction.listingId)).toBe(0);
  });

  it('preserves exact decimal precision', async () => {
    await bid('10000.25');

    const result = await bid('10500.25');

    expect(result.bidAmount).toBe('10500.25');

    const current = await getCurrentBid(
      auction.listingId,
    );

    expect(current.minimumNextBid).toBe('11000.25');
  });

  // ========================================
  // 2. Account and eligibility rules
  // ========================================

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

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'Bidder is not eligible',
    });
  });

  it('rejects an unverified bidder', async () => {
    await pool.query(
      `UPDATE bidder
       SET verification_status = 'PENDING'
       WHERE user_id = $1`,
      [bidder.userId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'Bidder is not eligible',
    });
  });

  it('rejects a dealer with an expired tax card', async () => {
    const dealer = await createRegisteredBidder(
      auction.sessionId,
      {
        bidderType: 'DEALER',
        taxCardExpiryDate: '2000-01-01',
      },
    );

    await expect(
      insertBid(
        dealer.userId,
        auction.listingId,
        '10000.00',
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'Bidder is not eligible',
    });
  });

  // ========================================
  // 3. Registration and deposit rules
  // ========================================

  it('rejects an unregistered bidder', async () => {
    const unregistered = await createBidder();

    await expect(
      insertBid(
        unregistered.userId,
        auction.listingId,
        '10000.00',
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'You must register for this auction session first',
    });
  });

  it('rejects a registered bidder without payment', async () => {
    await pool.query(
      `DELETE FROM payment
       WHERE bidder_id = $1
         AND session_id = $2`,
      [bidder.userId, auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'A valid paid session deposit is required',
    });
  });

  it('rejects a pending deposit', async () => {
    await pool.query(
      `UPDATE payment
       SET payment_status = 'PENDING'
       WHERE bidder_id = $1
         AND session_id = $2`,
      [bidder.userId, auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'A valid paid session deposit is required',
    });
  });

  it('rejects an incorrect deposit amount', async () => {
    await pool.query(
      `UPDATE payment
       SET amount = 4000
       WHERE bidder_id = $1
         AND session_id = $2`,
      [bidder.userId, auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'A valid paid session deposit is required',
    });
  });

  it.each([
    'ELIGIBLE',
    'REFUNDED',
    'FORFEITED',
  ])('rejects deposit refund status %s', async (status) => {
    await pool.query(
      `UPDATE participates_in
       SET refund_status = $1
       WHERE bidder_id = $2
         AND session_id = $3`,
      [status, bidder.userId, auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'A valid paid session deposit is required',
    });
  });

  // ========================================
  // 4. Auction status and time
  // ========================================

  it.each([
    'DRAFT',
    'PENDING_APPROVAL',
    'SCHEDULED',
    'SUSPENDED',
    'CLOSED',
    'CANCELLED',
  ])('rejects session status %s', async (status) => {
    await pool.query(
      `UPDATE auction_session
       SET session_status = $1
       WHERE session_id = $2`,
      [status, auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Auction is not accepting bids',
    });
  });

  it('rejects a listing that is not live', async () => {
    await pool.query(
      `UPDATE auction_listing
       SET listing_status = 'SCHEDULED'
       WHERE listing_id = $1`,
      [auction.listingId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Auction is not accepting bids',
    });
  });

  it('rejects an auction that has not started', async () => {
    await pool.query(
      `UPDATE auction_session
       SET start_time = NOW() + INTERVAL '1 hour',
           end_time = NOW() + INTERVAL '2 hours'
       WHERE session_id = $1`,
      [auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Auction is not accepting bids',
    });
  });

  it('rejects an expired auction even if status is LIVE', async () => {
    await pool.query(
      `UPDATE auction_session
       SET start_time = NOW() - INTERVAL '2 hours',
           end_time = NOW() - INTERVAL '1 hour'
       WHERE session_id = $1`,
      [auction.sessionId],
    );

    await expect(
      bid('10000.00'),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'Auction is not accepting bids',
    });
  });

  // ========================================
  // 5. Timestamp integrity
  // ========================================

  it('assigns a timestamp using the database clock', async () => {
    const before = await pool.query('SELECT clock_timestamp() AS actual_time');
    const result = await bid('10000.00');
    const after = await pool.query('SELECT clock_timestamp() AS actual_time');
    expect(result.bidTimestamp.getTime()).toBeGreaterThanOrEqual(before.rows[0].actual_time.getTime());
    expect(result.bidTimestamp.getTime()).toBeLessThanOrEqual(after.rows[0].actual_time.getTime());
  });

  // ========================================
  // 6. Current highest bid query
  // ========================================

  it('returns the starting price when no bids exist', async () => {
    const current = await getCurrentBid(
      auction.listingId,
    );

    expect(current.currentBidId).toBeNull();
    expect(current.currentBidAmount).toBeNull();
    expect(current.minimumNextBid).toBe('10000.00');
  });

  it('returns the actual highest bid and next minimum', async () => {
    await bid('10000.00');
    await bid('10500.00');

    const highest = await bid('12000.00');

    const current = await getCurrentBid(
      auction.listingId,
    );

    expect(current.currentBidId).toBe(highest.bidId);
    expect(current.currentBidAmount).toBe('12000.00');
    expect(current.minimumNextBid).toBe('12500.00');
  });

  it('rejects a nonexistent listing', async () => {
    await expect(
      insertBid(
        bidder.userId,
        '9223372036854775807',
        '10000.00',
      ),
    ).rejects.toMatchObject({
      statusCode: 404,
      message: 'Auction listing not found',
    });
  });
  it('requires explicit confirmation before a bidder raises their own highest bid', async () => {
    await bid('10000.00');
    await expect(placeBid(bidder.userId, auction.listingId, { bidAmount: '10500.00' }))
      .rejects.toMatchObject({ statusCode: 409, details: { code: 'SELF_OUTBID_CONFIRMATION_REQUIRED', minimumNextBid: '10500.00' } });
    expect(await countBids(auction.listingId)).toBe(1);
    await expect(placeBid(bidder.userId, auction.listingId, { bidAmount: '10500.00', confirmSelfOutbid: true }))
      .resolves.toMatchObject({ bidAmount: '10500.00' });
  });

  it('allows a different bidder to raise the price without confirmation', async () => {
    await bid('10000.00');
    const other = await createRegisteredBidder(auction.sessionId);
    await expect(placeBid(other.userId, auction.listingId, { bidAmount: '10500.00' }))
      .resolves.toMatchObject({ bidderId: other.userId });
  });

  it('rejects an individual in a bulk and scrap session', async () => {
    await pool.query("UPDATE auction_session SET session_type = 'BULK_AND_SCRAP' WHERE session_id = $1", [auction.sessionId]);
    await expect(bid('10000.00')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('accepts a dealer whose tax card expires today UTC', async () => {
    const dealer = await createRegisteredBidder(auction.sessionId, {
      bidderType: 'DEALER', taxCardExpiryDate: new Date().toISOString().slice(0, 10),
    });
    await expect(insertBid(dealer.userId, auction.listingId, '10000.00')).resolves.toMatchObject({ bidAmount: '10000.00' });
  });

  it('does not impose the session deposit as a bidding price floor', async () => {
    await pool.query('UPDATE auction_listing SET starting_price = 4000 WHERE listing_id = $1', [auction.listingId]);
    await expect(bid('4000.00')).resolves.toMatchObject({ bidAmount: '4000.00' });
  });

  it('retains the unique index as a direct SQL safety net', async () => {
    await bid('10000.00');
    const other = await createRegisteredBidder(auction.sessionId);
    await expect(pool.query('INSERT INTO bid (bidder_id, listing_id, bid_amount) VALUES ($1, $2, $3)',
      [other.userId, auction.listingId, '10000.00']))
      .rejects.toMatchObject({ code: '23505', constraint: 'uq_bid_listing_amount' });
    expect(await countBids(auction.listingId)).toBe(1);
  });

  it('preserves existing bids and refuses new bids after real session cancellation', async () => {
    await bid('10000.00');
    const admin = await createAdmin();
    await cancelAuctionSession(admin.userId, auction.sessionId, 'Integration test cancellation');
    await expect(bid('10500.00')).rejects.toMatchObject({ statusCode: 409 });
    expect(await countBids(auction.listingId)).toBe(1);
    expect(await getCurrentBid(auction.listingId)).toMatchObject({ sessionStatus: 'CANCELLED', listingStatus: 'CANCELLED', currentBidAmount: '10000.00' });
  });

});
