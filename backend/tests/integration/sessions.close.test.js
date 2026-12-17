import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../src/db/pool.js';
import * as auditRepository from '../../src/modules/audit/audit.repository.js';
import { closeSession } from '../../src/modules/sessions/sessions.service.js';
import {
  createBidder,
  createListing,
  createLot,
  createSeller,
  createSession,
} from '../helpers/factories.js';
import { registerBidder } from '../helpers/bids-fixtures.js';
import { resetDatabase } from '../helpers/db.js';

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

async function getDbNowMs() {
  const { rows } = await pool.query('SELECT clock_timestamp() AS now');
  return rows[0].now.getTime();
}

async function createEndedLiveSession({ sellerId } = {}) {
  const now = await getDbNowMs();
  const seller = sellerId ? { userId: sellerId } : await createSeller();
  return createSession({
    sellerId: seller.userId,
    startTime: new Date(now - 2 * 3600000).toISOString(),
    endTime: new Date(now - 60000).toISOString(),
    sessionStatus: 'LIVE',
    depositAmount: '5000.00',
    sessionType: 'SINGLE_VEHICLES',
  });
}

async function createLiveListing(sessionId, overrides = {}) {
  const lot = await createLot({ lotStatus: 'LISTED' });
  return createListing({
    sessionId,
    lotId: lot.lotId,
    startingPrice: '10000.00',
    minBidIncrement: '500.00',
    listingStatus: 'LIVE',
    ...overrides,
  });
}

async function seedBid({ listingId, bidderId, bidAmount, bidTimestamp }) {
  const { rows } = await pool.query(
    `INSERT INTO bid (listing_id, bidder_id, bid_amount, bid_timestamp)
     VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW()))
     RETURNING bid_id, bid_amount, bid_timestamp`,
    [listingId, bidderId, bidAmount, bidTimestamp ?? null],
  );
  return rows[0];
}

async function getSessionLogs(sessionId) {
  const { rows } = await pool.query(
    `SELECT
       a.actor_type,
       a.admin_id,
       a.action_type,
       a.action_description,
       s.previous_session_status,
       s.new_session_status
     FROM session_log s
     JOIN audit_log a ON a.log_id = s.log_id
     WHERE s.session_id = $1
     ORDER BY a.log_id`,
    [sessionId],
  );
  return rows;
}

describe('closeSession', () => {
  it('closes an ended LIVE session with mixed won and unsold listings, updates deposits, and writes SYSTEM audit log', async () => {
    const { sessionId } = await createEndedLiveSession();
    const wonListing1 = await createLiveListing(sessionId);
    const wonListing2 = await createLiveListing(sessionId);
    const unsoldListing = await createLiveListing(sessionId);

    const winnerA = await createBidder();
    const loserB = await createBidder();
    const passiveC = await createBidder();

    await registerBidder(winnerA.userId, sessionId);
    await registerBidder(loserB.userId, sessionId);
    await registerBidder(passiveC.userId, sessionId);

    // Listing 1: loserB bids first, winnerA outbids -> winnerA wins.
    await seedBid({
      listingId: wonListing1.listingId,
      bidderId: loserB.userId,
      bidAmount: '10000.00',
    });
    await seedBid({
      listingId: wonListing1.listingId,
      bidderId: winnerA.userId,
      bidAmount: '12500.50',
    });

    // Listing 2: winnerA also wins a second listing -> still 1 HELD deposit.
    await seedBid({
      listingId: wonListing2.listingId,
      bidderId: winnerA.userId,
      bidAmount: '15000.00',
    });

    // Listing 3 has zero bids -> UNSOLD and lot released to AVAILABLE.
    const closed = await closeSession(sessionId, { actorType: 'SYSTEM' });

    expect(closed.sessionId).toBe(sessionId);
    expect(closed.sessionStatus).toBe('CLOSED');

    const { rows: listingRows } = await pool.query(
      `SELECT listing_id, listing_status, winner_bidder_id, winning_price,
              win_date, approval_status, approved_by_seller_id, approval_date
       FROM auction_listing
       WHERE session_id = $1
       ORDER BY listing_id`,
      [sessionId],
    );

    expect(listingRows).toHaveLength(3);
    expect(listingRows[0]).toMatchObject({
      listing_id: wonListing1.listingId,
      listing_status: 'PENDING_APPROVAL',
      winner_bidder_id: winnerA.userId,
      winning_price: '12500.50',
      approval_status: 'PENDING',
      approved_by_seller_id: null,
      approval_date: null,
    });
    expect(listingRows[0].win_date).toBeInstanceOf(Date);

    expect(listingRows[1]).toMatchObject({
      listing_id: wonListing2.listingId,
      listing_status: 'PENDING_APPROVAL',
      winner_bidder_id: winnerA.userId,
      winning_price: '15000.00',
      approval_status: 'PENDING',
      approved_by_seller_id: null,
      approval_date: null,
    });
    expect(listingRows[1].win_date).toBeInstanceOf(Date);

    expect(listingRows[2]).toMatchObject({
      listing_id: unsoldListing.listingId,
      listing_status: 'UNSOLD',
      winner_bidder_id: null,
      winning_price: null,
      win_date: null,
      approval_status: null,
    });

    const { rows: lotRows } = await pool.query(
      `SELECT lot_id, lot_status FROM lot WHERE lot_id = ANY($1::bigint[]) ORDER BY lot_id`,
      [[wonListing1.lotId, wonListing2.lotId, unsoldListing.lotId]],
    );
    expect(lotRows).toEqual([
      { lot_id: wonListing1.lotId, lot_status: 'LISTED' },
      { lot_id: wonListing2.lotId, lot_status: 'LISTED' },
      { lot_id: unsoldListing.lotId, lot_status: 'AVAILABLE' },
    ]);

    const { rows: participations } = await pool.query(
      `SELECT bidder_id, refund_status
       FROM participates_in
       WHERE session_id = $1
       ORDER BY bidder_id`,
      [sessionId],
    );
    expect(participations).toEqual([
      { bidder_id: winnerA.userId, refund_status: 'HELD' },
      { bidder_id: loserB.userId, refund_status: 'ELIGIBLE' },
      { bidder_id: passiveC.userId, refund_status: 'ELIGIBLE' },
    ]);

    const logs = await getSessionLogs(sessionId);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actor_type: 'SYSTEM',
      admin_id: null,
      action_type: 'CLOSE_SESSION',
      previous_session_status: 'LIVE',
      new_session_status: 'CLOSED',
    });
  });

  it('marks every registered bidder deposit ELIGIBLE when all listings receive zero bids', async () => {
    const { sessionId } = await createEndedLiveSession();
    const { lotId, listingId } = await createLiveListing(sessionId);
    const bidder1 = await createBidder();
    const bidder2 = await createBidder();
    await registerBidder(bidder1.userId, sessionId);
    await registerBidder(bidder2.userId, sessionId);

    const closed = await closeSession(sessionId);
    expect(closed.sessionStatus).toBe('CLOSED');

    const {
      rows: [listing],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listingId],
    );
    expect(listing.listing_status).toBe('UNSOLD');

    const {
      rows: [lot],
    } = await pool.query('SELECT lot_status FROM lot WHERE lot_id = $1', [
      lotId,
    ]);
    expect(lot.lot_status).toBe('AVAILABLE');

    const { rows: participations } = await pool.query(
      'SELECT bidder_id, refund_status FROM participates_in WHERE session_id = $1 ORDER BY bidder_id',
      [sessionId],
    );
    expect(participations).toEqual([
      { bidder_id: bidder1.userId, refund_status: 'ELIGIBLE' },
      { bidder_id: bidder2.userId, refund_status: 'ELIGIBLE' },
    ]);
  });

  it('throws 404 when session does not exist', async () => {
    await expect(closeSession('999999999')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('rejects closing a LIVE session whose end_time has not passed yet', async () => {
    const now = await getDbNowMs();
    const { sessionId } = await createSession({
      startTime: new Date(now - 3600000).toISOString(),
      endTime: new Date(now + 3600000).toISOString(),
      sessionStatus: 'LIVE',
    });
    const { listingId } = await createLiveListing(sessionId);

    await expect(closeSession(sessionId)).rejects.toMatchObject({
      statusCode: 409,
    });

    const {
      rows: [session],
    } = await pool.query(
      'SELECT session_status FROM auction_session WHERE session_id = $1',
      [sessionId],
    );
    expect(session.session_status).toBe('LIVE');

    const {
      rows: [listing],
    } = await pool.query(
      'SELECT listing_status FROM auction_listing WHERE listing_id = $1',
      [listingId],
    );
    expect(listing.listing_status).toBe('LIVE');
    expect(await getSessionLogs(sessionId)).toEqual([]);
  });

  it.each([
    'DRAFT',
    'PENDING_APPROVAL',
    'SCHEDULED',
    'SUSPENDED',
    'CLOSED',
    'CANCELLED',
  ])('rejects closing a session in %s status', async (status) => {
    const now = await getDbNowMs();
    const { sessionId } = await createSession({
      startTime: new Date(now - 2 * 3600000).toISOString(),
      endTime: new Date(now - 60000).toISOString(),
      sessionStatus: status,
    });

    await expect(closeSession(sessionId)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(await getSessionLogs(sessionId)).toEqual([]);
  });

  it('rejects non-SYSTEM actorType without modifying session state', async () => {
    const { sessionId } = await createEndedLiveSession();

    await expect(
      closeSession(sessionId, { actorType: 'ADMIN' }),
    ).rejects.toThrow(TypeError);

    const {
      rows: [session],
    } = await pool.query(
      'SELECT session_status FROM auction_session WHERE session_id = $1',
      [sessionId],
    );
    expect(session.session_status).toBe('LIVE');
  });

  it('serializes concurrent closeSession calls so only one closes and writes one audit log', async () => {
    const { sessionId } = await createEndedLiveSession();
    const { listingId } = await createLiveListing(sessionId);
    const bidder = await createBidder();
    await registerBidder(bidder.userId, sessionId);
    await seedBid({
      listingId,
      bidderId: bidder.userId,
      bidAmount: '11000.00',
    });

    const results = await Promise.allSettled([
      closeSession(sessionId),
      closeSession(sessionId),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(fulfilled[0].value.sessionStatus).toBe('CLOSED');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ statusCode: 409 });

    expect(await getSessionLogs(sessionId)).toHaveLength(1);
  });

  it('rolls back all listing, lot, deposit, and session changes if audit insert fails', async () => {
    const { sessionId } = await createEndedLiveSession();
    const won = await createLiveListing(sessionId);
    const unsold = await createLiveListing(sessionId);
    const winner = await createBidder();
    const nonWinner = await createBidder();
    await registerBidder(winner.userId, sessionId);
    await registerBidder(nonWinner.userId, sessionId);
    await seedBid({
      listingId: won.listingId,
      bidderId: winner.userId,
      bidAmount: '12000.00',
    });

    vi.spyOn(auditRepository, 'insertSessionAuditLog').mockRejectedValueOnce(
      new Error('Simulated audit failure'),
    );

    await expect(closeSession(sessionId)).rejects.toThrow(
      'Simulated audit failure',
    );

    const {
      rows: [session],
    } = await pool.query(
      'SELECT session_status FROM auction_session WHERE session_id = $1',
      [sessionId],
    );
    expect(session.session_status).toBe('LIVE');

    const { rows: listings } = await pool.query(
      `SELECT listing_id, listing_status, winner_bidder_id, winning_price, approval_status
       FROM auction_listing WHERE session_id = $1 ORDER BY listing_id`,
      [sessionId],
    );
    expect(listings).toEqual([
      {
        listing_id: won.listingId,
        listing_status: 'LIVE',
        winner_bidder_id: null,
        winning_price: null,
        approval_status: null,
      },
      {
        listing_id: unsold.listingId,
        listing_status: 'LIVE',
        winner_bidder_id: null,
        winning_price: null,
        approval_status: null,
      },
    ]);

    const { rows: lots } = await pool.query(
      'SELECT lot_id, lot_status FROM lot WHERE lot_id = ANY($1::bigint[]) ORDER BY lot_id',
      [[won.lotId, unsold.lotId]],
    );
    expect(lots).toEqual([
      { lot_id: won.lotId, lot_status: 'LISTED' },
      { lot_id: unsold.lotId, lot_status: 'LISTED' },
    ]);

    const { rows: participations } = await pool.query(
      'SELECT bidder_id, refund_status FROM participates_in WHERE session_id = $1 ORDER BY bidder_id',
      [sessionId],
    );
    expect(participations).toEqual([
      { bidder_id: winner.userId, refund_status: 'HELD' },
      { bidder_id: nonWinner.userId, refund_status: 'HELD' },
    ]);
    expect(await getSessionLogs(sessionId)).toEqual([]);
  });
});
