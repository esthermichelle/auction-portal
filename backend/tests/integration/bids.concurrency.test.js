import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { setTimeout as delay } from 'node:timers/promises';

import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';

import {
  createLiveAuction,
  createRegisteredBidder,
  insertBid,
  countBids,
  getCurrentBid,
} from '../helpers/bids-fixtures.js';


// Observe a real lock wait by the service's pool connection.
async function waitForBlock(blockerPid) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM pg_stat_activity
         WHERE $1::integer = ANY(pg_blocking_pids(pid))) AS blocked`,
      [blockerPid],
    );
    if (rows[0].blocked) return;
    await delay(25);
  }
  throw new Error('Expected service transaction did not wait for the listing lock');
}

async function lockListing(client, listingId) {
  await client.query('SELECT listing_id FROM auction_listing WHERE listing_id = $1 FOR UPDATE', [listingId]);
}

// A controlled first transaction holds the same lock as the service.
async function seedLockedBid(client, bidderId, listingId, amount) {
  await lockListing(client, listingId);
  await client.query('INSERT INTO bid (bidder_id, listing_id, bid_amount) VALUES ($1, $2, $3)',
    [bidderId, listingId, amount]);
}

async function runBlockedBid({ prepareBlocker, waitingBid, beforeRelease }) {
  const first = await pool.connect();
  let pending;
  try {
    await first.query('BEGIN');
    const { rows } = await first.query('SELECT pg_backend_pid() AS pid');
    await prepareBlocker(first);
    pending = waitingBid().then((result) => ({ result }), (error) => ({ error }));
    await waitForBlock(rows[0].pid);
    if (beforeRelease) await beforeRelease(first);
    await first.query('COMMIT');
    return await pending;
  } finally {
    await first.query('ROLLBACK').catch(() => {});
    first.release();
    if (pending) await pending;
  }
}

describe('Bidding concurrency and race conditions', () => {
  let auction;
  let bidderA;
  let bidderB;

  beforeEach(async () => {
    await resetDatabase();

    auction = await createLiveAuction();

    bidderA = await createRegisteredBidder(
      auction.sessionId,
    );

    bidderB = await createRegisteredBidder(
      auction.sessionId,
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  // ========================================
  // 1. Real concurrent equal bids
  // ========================================

  it('accepts only one of two concurrent equal bids', async () => {
    const outcome = await runBlockedBid({
      prepareBlocker: (client) => seedLockedBid(client, bidderA.userId, auction.listingId, '10000.00'),

      waitingBid: () => insertBid(bidderB.userId, auction.listingId, '10000.00'),
    });

    expect(outcome.error).toMatchObject({
      statusCode: 409, message: 'Bid amount is below the required minimum',
    });

    expect(await countBids(auction.listingId)).toBe(1);

    const current = await getCurrentBid(
      auction.listingId,
    );

    expect(current.highestBidAmount).toBe('10000.00');
    expect(current.minimumNextBid).toBe('10500.00');
  }, 20000);

  // ========================================
  // 2. Concurrent valid higher bid
  // ========================================

  it('accepts a waiting bid that meets the new minimum', async () => {
    const outcome = await runBlockedBid({
      prepareBlocker: (client) => seedLockedBid(client, bidderA.userId, auction.listingId, '10000.00'),

      waitingBid: () => insertBid(bidderB.userId, auction.listingId, '10500.00'),
    });

    expect(outcome.error).toBeUndefined();

    expect(outcome.result.bidAmount).toBe('10500.00');

    expect(await countBids(auction.listingId)).toBe(2);
  }, 20000);

  // ========================================
  // 3. Concurrent insufficient increment
  // ========================================

  it('rejects a waiting bid below the updated minimum', async () => {
    const outcome = await runBlockedBid({
      prepareBlocker: (client) => seedLockedBid(client, bidderA.userId, auction.listingId, '10000.00'),

      waitingBid: () => insertBid(bidderB.userId, auction.listingId, '10200.00'),
    });

    expect(outcome.error).toMatchObject({
      statusCode: 409, message: 'Bid amount is below the required minimum',
    });

    expect(await countBids(auction.listingId)).toBe(1);
  }, 20000);

  // ========================================
  // 4. Cancellation versus bidding
  // ========================================

  it('rejects a bid waiting behind session cancellation', async () => {
    const outcome = await runBlockedBid({
      prepareBlocker: async (client) => {
        await client.query(
          `SELECT session_id
           FROM auction_session
           WHERE session_id = $1
           FOR UPDATE`,
          [auction.sessionId],
        );

        await lockListing(client, auction.listingId);
        await client.query("UPDATE auction_listing SET listing_status = 'CANCELLED' WHERE listing_id = $1", [auction.listingId]);
        await client.query(
          `UPDATE auction_session
           SET session_status = 'CANCELLED'
           WHERE session_id = $1`,
          [auction.sessionId],
        );
      },

      waitingBid: () => insertBid(bidderA.userId, auction.listingId, '10000.00'),
    });

    expect(outcome.error).toMatchObject({
      statusCode: 409, message: 'Auction is not accepting bids',
    });

    expect(await countBids(auction.listingId)).toBe(0);
  }, 20000);

  // ========================================
  // 5. Auction expires while waiting
  // ========================================

  it('rejects a bid if the auction expires during lock waiting', async () => {
    const { rows } = await pool.query(
      `UPDATE auction_session
       SET end_time = clock_timestamp() + INTERVAL '2 seconds'
       WHERE session_id = $1
       RETURNING end_time`,
      [auction.sessionId],
    );

    const endTime = rows[0].end_time;

    const outcome = await runBlockedBid({
      prepareBlocker: (client) =>
        client.query(
          `SELECT listing_id
           FROM auction_listing
           WHERE listing_id = $1
           FOR NO KEY UPDATE`,
          [auction.listingId],
        ),

      waitingBid: () => insertBid(bidderA.userId, auction.listingId, '10000.00'),

      beforeRelease: async (client) => {
        // Wait until the auction has actually expired.
        await client.query(
          `SELECT pg_sleep(
             GREATEST(
               0,
               EXTRACT(
                 EPOCH FROM (
                   $1::TIMESTAMPTZ - clock_timestamp()
                 )
               )
             )::DOUBLE PRECISION + 0.1
           )`,
          [endTime],
        );
      },
    });

    expect(outcome.error).toMatchObject({
      statusCode: 409, message: 'Auction is not accepting bids',
    });

    expect(await countBids(auction.listingId)).toBe(0);
  }, 20000);

  // ========================================
  // 6. Stress test: 100 equal bid requests
  // ========================================

  it('accepts exactly one of 100 equal bid requests', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, index) =>
        insertBid(
          index % 2 === 0
            ? bidderA.userId
            : bidderB.userId,
          auction.listingId,
          '10000.00',
        ),
      ),
    );

    const accepted = results.filter(
      (result) => result.status === 'fulfilled',
    );

    const rejected = results.filter(
      (result) => result.status === 'rejected',
    );

    expect(accepted).toHaveLength(1);
    expect(rejected).toHaveLength(99);

    for (const result of rejected) {
      expect(result.reason).toMatchObject({ statusCode: 409, message: 'Bid amount is below the required minimum' });
    }

    expect(await countBids(auction.listingId)).toBe(1);
  }, 60000);

  // ========================================
  // 7. Concurrent increasing amounts
  // ========================================

  it('preserves the minimum increment under concurrent requests', async () => {
    const amounts = Array.from(
      { length: 20 },
      (_, index) => 10000 + index * 500,
    );

    const results = await Promise.allSettled(
      amounts.map((amount, index) =>
        insertBid(
          index % 2 === 0
            ? bidderA.userId
            : bidderB.userId,
          auction.listingId,
          String(amount),
        ),
      ),
    );

    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toMatchObject({ statusCode: 409, message: 'Bid amount is below the required minimum' });
      }
    }

    const { rows } = await pool.query(
      `SELECT bid_amount
       FROM bid
       WHERE listing_id = $1
       ORDER BY bid_amount ASC`,
      [auction.listingId],
    );

    expect(rows.length).toBeGreaterThan(0);

    const acceptedAmounts = rows.map(
      (row) => Number(row.bid_amount),
    );

    expect(acceptedAmounts.at(-1)).toBe(
      Math.max(...amounts),
    );

    for (let i = 1; i < acceptedAmounts.length; i++) {
      expect(
        acceptedAmounts[i] - acceptedAmounts[i - 1],
      ).toBeGreaterThanOrEqual(500);
    }

    const successfulRequests = results.filter(
      (result) => result.status === 'fulfilled',
    );

    expect(rows.length).toBe(successfulRequests.length);
  }, 30000);
});
