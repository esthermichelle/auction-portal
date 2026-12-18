import { pool } from '../../db/pool.js';

const SESSION_COLUMNS = `session_id, start_time, end_time, session_status,
  deposit_amount, session_type, seller_id`;

function mapSession(row) {
  return {
    sessionId: row.session_id,
    startTime: row.start_time,
    endTime: row.end_time,
    sessionStatus: row.session_status,
    depositAmount: row.deposit_amount,
    sessionType: row.session_type,
    sellerId: row.seller_id,
  };
}

function mapListing(row) {
  return {
    listingId: row.listing_id,
    lotId: row.lot_id,
    startingPrice: row.starting_price,
    minBidIncrement: row.min_bid_increment,
    listingStatus: row.listing_status,
  };
}

function toIsoOrNull(value) {
  return value ? new Date(value).toISOString() : null;
}

function mapSessionListing(listing, includeSettlementFields) {
  const base = {
    ...mapListing(listing),
    lotType: listing.lot_type,
    winningPrice: listing.winning_price ?? null,
    winDate: toIsoOrNull(listing.win_date),
    approvalStatus: listing.approval_status ?? null,
  };
  if (!includeSettlementFields) {
    return base;
  }
  return {
    ...base,
    winnerBidderId: listing.winner_bidder_id ?? null,
    approvalDate: toIsoOrNull(listing.approval_date),
  };
}

export async function getTimeChecks(startTime, endTime, client = pool) {
  const { rows } = await client.query(
    `SELECT $2::timestamptz > $1::timestamptz AS valid_range,
            $1::timestamptz > NOW() AS starts_in_future`,
    [startTime, endTime],
  );
  return {
    validRange: rows[0].valid_range,
    startsInFuture: rows[0].starts_in_future,
  };
}

export async function getSessionPatchTimeChecks(
  sessionId,
  { startTime = null, endTime = null },
  client,
) {
  const { rows } = await client.query(
    `SELECT
       COALESCE($3::timestamptz, end_time) > COALESCE($2::timestamptz, start_time) AS valid_range,
       COALESCE($2::timestamptz, start_time) > NOW() AS starts_in_future
     FROM auction_session
     WHERE session_id = $1`,
    [sessionId, startTime, endTime],
  );
  return {
    validRange: rows[0].valid_range,
    startsInFuture: rows[0].starts_in_future,
  };
}

export async function insertSession(
  { sellerId, startTime, endTime, depositAmount, sessionType },
  client = pool,
) {
  const { rows } = await client.query(
    `INSERT INTO auction_session
       (start_time, end_time, deposit_amount, session_type, seller_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${SESSION_COLUMNS}`,
    [startTime, endTime, depositAmount, sessionType, sellerId],
  );
  return mapSession(rows[0]);
}

export async function lockSession(sessionId, client) {
  const { rows } = await client.query(
    `SELECT ${SESSION_COLUMNS},
            start_time > NOW() AS starts_in_future,
            end_time > NOW() AS ends_in_future
     FROM auction_session
     WHERE session_id = $1
     FOR UPDATE`,
    [sessionId],
  );
  return rows[0]
    ? {
        ...mapSession(rows[0]),
        startsInFuture: rows[0].starts_in_future,
        endsInFuture: rows[0].ends_in_future,
      }
    : null;
}

export async function sessionExists(sessionId, client = pool) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM auction_session WHERE session_id = $1
     ) AS session_exists`,
    [sessionId],
  );
  return rows[0].session_exists;
}

export async function findSessionStatus(sessionId, client = pool) {
  const { rows } = await client.query(
    'SELECT session_status FROM auction_session WHERE session_id = $1',
    [sessionId],
  );
  return rows[0]?.session_status ?? null;
}

export async function updateSessionStatus(sessionId, status, client) {
  const { rows } = await client.query(
    `UPDATE auction_session SET session_status = $2
     WHERE session_id = $1
     RETURNING ${SESSION_COLUMNS}`,
    [sessionId, status],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function updateSessionStatusAndEndTime(
  sessionId,
  status,
  endTime,
  client,
) {
  const { rows } = await client.query(
    `UPDATE auction_session
     SET session_status = $2,
         end_time = COALESCE($3::timestamptz, end_time)
     WHERE session_id = $1
     RETURNING ${SESSION_COLUMNS}`,
    [sessionId, status, endTime],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function updateSessionEndTime(sessionId, endTime, client) {
  const { rows } = await client.query(
    `UPDATE auction_session
     SET end_time = $2::timestamptz
     WHERE session_id = $1
     RETURNING ${SESSION_COLUMNS}`,
    [sessionId, endTime],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function getEndTimeExtensionChecks(sessionId, newEndTime, client) {
  const { rows } = await client.query(
    `SELECT
       $2::timestamptz > NOW() AS is_in_future,
       $2::timestamptz > end_time AS is_after_current_end
     FROM auction_session
     WHERE session_id = $1`,
    [sessionId, newEndTime],
  );
  return {
    isInFuture: rows[0].is_in_future,
    isAfterCurrentEnd: rows[0].is_after_current_end,
  };
}

export async function upsertMonitor(adminId, sessionId, client) {
  await client.query(
    `INSERT INTO monitors (admin_id, session_id)
     VALUES ($1, $2)
     ON CONFLICT (admin_id, session_id) DO NOTHING`,
    [adminId, sessionId],
  );
}

export async function deleteMonitor(adminId, sessionId, client = pool) {
  await client.query(
    'DELETE FROM monitors WHERE admin_id = $1 AND session_id = $2',
    [adminId, sessionId],
  );
}

export async function hasAnyListing(sessionId, client) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM auction_listing WHERE session_id = $1
     ) AS has_listing`,
    [sessionId],
  );
  return rows[0].has_listing;
}

export async function hasListingAtOrBelowDeposit(
  sessionId,
  depositAmount,
  client,
) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM auction_listing
       WHERE session_id = $1 AND starting_price <= $2::numeric
     ) AS has_conflict`,
    [sessionId, depositAmount],
  );
  return rows[0].has_conflict;
}

export async function updateDraftSession(
  sessionId,
  {
    startTime = null,
    endTime = null,
    depositAmount = null,
    sessionType = null,
  },
  client,
) {
  const { rows } = await client.query(
    `UPDATE auction_session
     SET start_time = COALESCE($2::timestamptz, start_time),
         end_time = COALESCE($3::timestamptz, end_time),
         deposit_amount = COALESCE($4::numeric, deposit_amount),
         session_type = COALESCE($5, session_type)
     WHERE session_id = $1
     RETURNING ${SESSION_COLUMNS}`,
    [sessionId, startTime, endTime, depositAmount, sessionType],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function hasSessionLogHistory(sessionId, client) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM session_log WHERE session_id = $1
     ) AS has_history`,
    [sessionId],
  );
  return rows[0].has_history;
}

export async function findLatestSessionAuditDescription(
  sessionId,
  actionType,
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT a.action_description
     FROM audit_log a
     INNER JOIN session_log sl ON sl.log_id = a.log_id
     WHERE sl.session_id = $1
       AND a.action_type = $2
     ORDER BY a.action_timestamp DESC, a.log_id DESC
     LIMIT 1`,
    [sessionId, actionType],
  );
  return rows[0]?.action_description ?? null;
}

export async function deleteSessionListings(sessionId, client) {
  await client.query('DELETE FROM auction_listing WHERE session_id = $1', [
    sessionId,
  ]);
}

export async function deleteSession(sessionId, client) {
  await client.query('DELETE FROM auction_session WHERE session_id = $1', [
    sessionId,
  ]);
}

export async function lockSessionListing(sessionId, listingId, client) {
  const { rows } = await client.query(
    `SELECT listing_id, lot_id, session_id, starting_price,
            min_bid_increment, listing_status
     FROM auction_listing
     WHERE listing_id = $1 AND session_id = $2
     FOR UPDATE`,
    [listingId, sessionId],
  );
  return rows[0]
    ? { ...mapListing(rows[0]), sessionId: rows[0].session_id }
    : null;
}

export async function updateDraftListing(
  sessionId,
  listingId,
  { startingPrice = null, minBidIncrement = null },
  client,
) {
  const { rows } = await client.query(
    `UPDATE auction_listing
     SET starting_price = COALESCE($3::numeric, starting_price),
         min_bid_increment = COALESCE($4::numeric, min_bid_increment)
     WHERE listing_id = $1 AND session_id = $2
     RETURNING listing_id, lot_id, session_id, starting_price,
               min_bid_increment, listing_status`,
    [listingId, sessionId, startingPrice, minBidIncrement],
  );
  return rows[0]
    ? { ...mapListing(rows[0]), sessionId: rows[0].session_id }
    : null;
}

export async function deleteListing(sessionId, listingId, client) {
  await client.query(
    'DELETE FROM auction_listing WHERE listing_id = $1 AND session_id = $2',
    [listingId, sessionId],
  );
}

export async function isPriceGreaterThanDeposit(price, deposit, client = pool) {
  const { rows } = await client.query(
    'SELECT $1::numeric > $2::numeric AS greater_than_deposit',
    [price, deposit],
  );
  return rows[0].greater_than_deposit;
}

export async function lockLot(lotId, client) {
  const { rows } = await client.query(
    'SELECT lot_id, lot_type, lot_status FROM lot WHERE lot_id = $1 FOR UPDATE',
    [lotId],
  );
  return rows[0]
    ? {
        lotId: rows[0].lot_id,
        lotType: rows[0].lot_type,
        lotStatus: rows[0].lot_status,
      }
    : null;
}

export async function insertListing(
  { sessionId, lotId, startingPrice, minBidIncrement },
  client,
) {
  const { rows } = await client.query(
    `INSERT INTO auction_listing
       (starting_price, min_bid_increment, lot_id, session_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (lot_id) WHERE listing_status IN (
       'SCHEDULED', 'LIVE', 'PENDING_APPROVAL',
       'AWAITING_DOWN_PAYMENT', 'AWAITING_FINAL_PAYMENT', 'PAID'
     ) DO NOTHING
     RETURNING listing_id, lot_id, session_id, starting_price,
               min_bid_increment, listing_status`,
    [startingPrice, minBidIncrement, lotId, sessionId],
  );
  return rows[0]
    ? { ...mapListing(rows[0]), sessionId: rows[0].session_id }
    : null;
}

export async function markLotListed(lotId, client) {
  await client.query("UPDATE lot SET lot_status = 'LISTED' WHERE lot_id = $1", [
    lotId,
  ]);
}

export async function hasScheduledListing(sessionId, client = pool) {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM auction_listing
       WHERE session_id = $1 AND listing_status = 'SCHEDULED'
     ) AS has_listing`,
    [sessionId],
  );
  return rows[0].has_listing;
}

// Count and page share a statement snapshot, including an empty page.
export async function readSessions(
  { role, userId = null, sessionId = null, limit, offset },
  client = pool,
) {
  const { rows } = await client.query(
    `WITH visible AS (
       SELECT ${SESSION_COLUMNS}
       FROM auction_session
       WHERE (
         $1::text = 'ADMIN'
         OR ($1::text = 'SELLER' AND seller_id = $2::bigint)
         OR ($1::text = 'PUBLIC' AND session_status NOT IN ('DRAFT', 'PENDING_APPROVAL'))
       ) AND ($3::bigint IS NULL OR session_id = $3::bigint)
     ), page AS (
       SELECT ${SESSION_COLUMNS}
       FROM visible
       ORDER BY start_time, session_id
       LIMIT $4 OFFSET $5::bigint
     )
     SELECT totals.total_items, s.session_id, s.start_time, s.end_time,
            s.session_status, s.deposit_amount, s.session_type, s.seller_id,
            COALESCE((
              SELECT jsonb_agg(
                CASE
                  WHEN $1::text = 'PUBLIC' THEN jsonb_build_object(
                    'listing_id', al.listing_id::text,
                    'lot_id', al.lot_id::text,
                    'lot_type', l.lot_type,
                    'starting_price', al.starting_price::text,
                    'min_bid_increment', al.min_bid_increment::text,
                    'listing_status', al.listing_status,
                    'winning_price', al.winning_price::text,
                    'win_date', al.win_date,
                    'approval_status', al.approval_status
                  )
                  ELSE jsonb_build_object(
                    'listing_id', al.listing_id::text,
                    'lot_id', al.lot_id::text,
                    'lot_type', l.lot_type,
                    'starting_price', al.starting_price::text,
                    'min_bid_increment', al.min_bid_increment::text,
                    'listing_status', al.listing_status,
                    'winner_bidder_id', al.winner_bidder_id::text,
                    'winning_price', al.winning_price::text,
                    'win_date', al.win_date,
                    'approval_status', al.approval_status,
                    'approval_date', al.approval_date
                  )
                END
                ORDER BY al.listing_id
              )
              FROM auction_listing al
              JOIN lot l ON l.lot_id = al.lot_id
              WHERE al.session_id = s.session_id
            ), '[]'::jsonb) AS listings
     FROM (SELECT COUNT(*) AS total_items FROM visible) totals
     LEFT JOIN page s ON TRUE
     ORDER BY s.start_time, s.session_id`,
    [role, userId, sessionId, limit, offset],
  );
  const includeSettlementFields = role !== 'PUBLIC';
  return {
    totalItems: Number(rows[0].total_items),
    items: rows
      .filter((row) => row.session_id !== null)
      .map((row) => ({
        ...mapSession(row),
        listings: row.listings.map((listing) =>
          mapSessionListing(listing, includeSettlementFields),
        ),
      })),
  };
}

export async function lockSessionListings(sessionId, client) {
  const { rows } = await client.query(
    `SELECT listing_id, lot_id, listing_status
     FROM auction_listing WHERE session_id = $1
     ORDER BY listing_id FOR UPDATE`,
    [sessionId],
  );
  return rows.map((row) => ({
    listingId: row.listing_id,
    lotId: row.lot_id,
    listingStatus: row.listing_status,
  }));
}

export async function lockLots(lotIds, client) {
  await client.query(
    `SELECT lot_id FROM lot WHERE lot_id = ANY($1::bigint[])
     ORDER BY lot_id FOR UPDATE`,
    [lotIds],
  );
}

export async function cancelListings(listingIds, client) {
  await client.query(
    `UPDATE auction_listing SET listing_status = 'CANCELLED'
     WHERE listing_id = ANY($1::bigint[])`,
    [listingIds],
  );
}

export async function releaseLots(lotIds, client) {
  await client.query(
    `UPDATE lot l SET lot_status = 'AVAILABLE'
     WHERE l.lot_id = ANY($1::bigint[]) AND l.lot_status = 'LISTED'
       AND NOT EXISTS (
         SELECT 1 FROM auction_listing al
         WHERE al.lot_id = l.lot_id AND al.listing_status IN (
           'SCHEDULED', 'LIVE', 'PENDING_APPROVAL',
           'AWAITING_DOWN_PAYMENT', 'AWAITING_FINAL_PAYMENT', 'PAID'
         )
       )`,
    [lotIds],
  );
}

export async function markHeldDepositsEligible(sessionId, client) {
  await client.query(
    `UPDATE participates_in SET refund_status = 'ELIGIBLE'
     WHERE session_id = $1 AND refund_status = 'HELD'`,
    [sessionId],
  );
}

export async function lockDueSessions(client) {
  const { rows } = await client.query(
    `SELECT s.session_id FROM auction_session s
     WHERE s.session_status = 'SCHEDULED'
       -- No end_time filter: a session whose whole window passed while still
       -- SCHEDULED (e.g. server was down) is opened here and then closed by
       -- the auto-close job in the same pass, instead of staying stuck.
       AND s.start_time <= NOW()
       AND EXISTS (
         SELECT 1 FROM auction_listing al
         WHERE al.session_id = s.session_id AND al.listing_status = 'SCHEDULED'
       ) AND NOT EXISTS (
         SELECT 1 FROM auction_listing al
         WHERE al.session_id = s.session_id
           AND al.listing_status NOT IN ('SCHEDULED', 'CANCELLED')
       )
     ORDER BY s.session_id LIMIT 50 FOR UPDATE OF s SKIP LOCKED`,
  );
  return rows.map((row) => row.session_id);
}

export async function openScheduledListings(sessionId, client) {
  await client.query(
    `UPDATE auction_listing SET listing_status = 'LIVE'
     WHERE session_id = $1 AND listing_status = 'SCHEDULED'`,
    [sessionId],
  );
}

export async function findWinningBidsForListings(listingIds, client) {
  if (listingIds.length === 0) {
    return [];
  }
  const { rows } = await client.query(
    `SELECT DISTINCT ON (listing_id)
       listing_id,
       bidder_id AS winner_bidder_id,
       bid_amount AS winning_price
     FROM bid
     WHERE listing_id = ANY($1::bigint[])
     ORDER BY listing_id ASC, bid_amount DESC, bid_timestamp ASC, bid_id ASC`,
    [listingIds],
  );
  return rows.map((row) => ({
    listingId: row.listing_id,
    winnerBidderId: row.winner_bidder_id,
    winningPrice: row.winning_price,
  }));
}

export async function markListingsUnsold(listingIds, client) {
  await client.query(
    `UPDATE auction_listing
     SET listing_status = 'UNSOLD'
     WHERE listing_id = ANY($1::bigint[])
       AND listing_status = 'LIVE'`,
    [listingIds],
  );
}

export async function markListingsPendingApproval(wonListings, client) {
  const listingIds = wonListings.map(({ listingId }) => listingId);
  const winnerBidderIds = wonListings.map(
    ({ winnerBidderId }) => winnerBidderId,
  );
  const winningPrices = wonListings.map(({ winningPrice }) => winningPrice);

  await client.query(
    `UPDATE auction_listing al
     SET
       listing_status = 'PENDING_APPROVAL',
       winner_bidder_id = v.winner_bidder_id,
       winning_price = v.winning_price,
       win_date = NOW(),
       approval_status = 'PENDING'
     FROM unnest($1::bigint[], $2::bigint[], $3::numeric[])
       AS v(listing_id, winner_bidder_id, winning_price)
     WHERE al.listing_id = v.listing_id
       AND al.listing_status = 'LIVE'`,
    [listingIds, winnerBidderIds, winningPrices],
  );
}

export async function lockSessionParticipations(sessionId, client) {
  await client.query(
    `SELECT bidder_id
     FROM participates_in
     WHERE session_id = $1
     ORDER BY bidder_id ASC
     FOR UPDATE`,
    [sessionId],
  );
}

export async function markNonWinnerDepositsEligible(
  sessionId,
  winningBidderIds,
  client,
) {
  await client.query(
    `UPDATE participates_in
     SET refund_status = 'ELIGIBLE'
     WHERE session_id = $1
       AND refund_status = 'HELD'
       AND NOT (bidder_id = ANY($2::bigint[]))`,
    [sessionId, winningBidderIds],
  );
}
