import { pool } from '../../db/pool.js';

const RELEASE_PASS_SELECT_COLUMNS = `
  rp.release_pass_id,
  rp.release_pass_code,
  rp.issue_date,
  rp.release_status,
  rp.seller_id,
  rp.listing_id,
  al.session_id,
  al.lot_id,
  al.winner_bidder_id,
  al.winning_price,
  s.seller_id AS session_seller_id,
  l.lot_type
`;

const RELEASE_PASS_FROM = `
  FROM release_pass rp
  JOIN auction_listing al ON al.listing_id = rp.listing_id
  JOIN auction_session s ON s.session_id = al.session_id
  JOIN lot l ON l.lot_id = al.lot_id
`;

function mapReleasePassRecord(row) {
  return {
    releasePassId: row.release_pass_id,
    releasePassCode: row.release_pass_code,
    issueDate: row.issue_date,
    releaseStatus: row.release_status,
    sellerId: row.seller_id,
    listingId: row.listing_id,
    sessionId: row.session_id,
    lotId: row.lot_id,
    lotType: row.lot_type,
    winnerBidderId: row.winner_bidder_id,
    winningPrice: row.winning_price,
    sessionSellerId: row.session_seller_id,
  };
}

// --- Reads ---

export async function findReleasePassByListingId(listingId, client = pool) {
  const { rows } = await client.query(
    `SELECT ${RELEASE_PASS_SELECT_COLUMNS}
     ${RELEASE_PASS_FROM}
     WHERE rp.listing_id = $1`,
    [listingId],
  );
  return rows[0] ? mapReleasePassRecord(rows[0]) : null;
}

export async function findReleasePassByCode(code, client = pool) {
  const { rows } = await client.query(
    `SELECT ${RELEASE_PASS_SELECT_COLUMNS}
     ${RELEASE_PASS_FROM}
     WHERE rp.release_pass_code = $1`,
    [code],
  );
  return rows[0] ? mapReleasePassRecord(rows[0]) : null;
}

export async function listReleasePassesByBidder(
  bidderId,
  { limit, offset },
  client = pool,
) {
  // Count and page share a single statement snapshot, including empty pages.
  const { rows } = await client.query(
    `WITH filtered AS (
       SELECT ${RELEASE_PASS_SELECT_COLUMNS}
       ${RELEASE_PASS_FROM}
       WHERE al.winner_bidder_id = $1
     ), page AS (
       SELECT *
       FROM filtered
       ORDER BY issue_date DESC, release_pass_id DESC
       LIMIT $2 OFFSET $3::bigint
     )
     SELECT totals.total_items, p.*
     FROM (SELECT COUNT(*) AS total_items FROM filtered) totals
     LEFT JOIN page p ON TRUE
     ORDER BY p.issue_date DESC, p.release_pass_id DESC`,
    [bidderId, limit, offset],
  );

  return {
    totalItems: Number(rows[0].total_items),
    items: rows
      .filter((row) => row.release_pass_id !== null)
      .map(mapReleasePassRecord),
  };
}

// --- Writes ---

// ON CONFLICT on release_pass_code returns 0 rows without aborting the active
// transaction so the service can retry with a fresh random code.
export async function insertReleasePass(
  { releasePassCode, sellerId, listingId },
  client,
) {
  const { rows } = await client.query(
    `INSERT INTO release_pass (
       release_pass_code,
       release_status,
       seller_id,
       listing_id
     )
     VALUES ($1, 'ISSUED', $2, $3)
     ON CONFLICT (release_pass_code) DO NOTHING
     RETURNING
       release_pass_id,
       release_pass_code,
       issue_date,
       release_status,
       seller_id,
       listing_id`,
    [releasePassCode, sellerId, listingId],
  );

  if (!rows[0]) {
    return null;
  }

  return {
    releasePassId: rows[0].release_pass_id,
    releasePassCode: rows[0].release_pass_code,
    issueDate: rows[0].issue_date,
    releaseStatus: rows[0].release_status,
    sellerId: rows[0].seller_id,
    listingId: rows[0].listing_id,
  };
}

export async function markLotItemsReleased(lotId, client) {
  const { rows } = await client.query(
    `UPDATE item
     SET item_status = 'RELEASED'
     WHERE lot_id = $1
       AND item_status = 'IN_YARD'
     RETURNING item_id, item_status`,
    [lotId],
  );

  return rows.map((row) => ({
    itemId: row.item_id,
    itemStatus: row.item_status,
  }));
}
