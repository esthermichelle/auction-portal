import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';

// ==========================================
// 1. Shared helpers
// ==========================================

// Find and lock a session inside a transaction
async function lockSession(client, sessionId) {
  const result = await client.query(
    `SELECT *
     FROM auction_session
     WHERE session_id = $1
     FOR UPDATE`,
    [sessionId],
  );

  if (result.rows.length === 0) {
    throw new AppError(404, 'Auction session not found');
  }

  return result.rows[0];
}

// Check seller ownership
function ensureOwner(session, sellerId) {
  if (String(session.seller_id) !== String(sellerId)) {
    throw new AppError(403, 'You do not own this auction session');
  }
}

// Record an administrative or automated action
async function writeSessionLog(
  client,
  sessionId,
  previousStatus,
  newStatus,
  action,
  adminId = null,
) {
  const actorType = adminId === null ? 'SYSTEM' : 'ADMIN';

  const result = await client.query(
    `INSERT INTO audit_log (
       log_type,
       actor_type,
       action_type,
       admin_id
     )
     VALUES ('SESSION', $1, $2, $3)
     RETURNING log_id`,
    [actorType, action, adminId],
  );

  await client.query(
    `INSERT INTO session_log (
       log_id,
       previous_session_status,
       new_session_status,
       session_id
     )
     VALUES ($1, $2, $3, $4)`,
    [result.rows[0].log_id, previousStatus, newStatus, sessionId],
  );
}

// Update session status
async function updateSessionStatus(client, sessionId, status) {
  const result = await client.query(
    `UPDATE auction_session
     SET session_status = $2
     WHERE session_id = $1
     RETURNING *`,
    [sessionId, status],
  );

  return result.rows[0];
}

// ==========================================
// 2. Create Auction Session
// ==========================================

export async function createAuctionSession(sellerId, data) {
  const { start_time, end_time, deposit_amount, session_type } = data;

  if (new Date(end_time) <= new Date(start_time)) {
    throw new AppError(400, 'End time must be after start time');
  }

  if (new Date(start_time) <= new Date()) {
    throw new AppError(400, 'Start time must be in the future');
  }

  const result = await pool.query(
    `INSERT INTO auction_session (
       start_time,
       end_time,
       deposit_amount,
       session_type,
       seller_id
     )
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [start_time, end_time, deposit_amount, session_type, sellerId],
  );

  return result.rows[0];
}

// ==========================================
// 3. Add Auction Listing
// ==========================================

export async function addListing(sellerId, sessionId, data) {
  const { lot_id, starting_price, min_bid_increment } = data;

  return withTransaction(async (client) => {
    const session = await lockSession(client, sessionId);

    ensureOwner(session, sellerId);

    // Prevent changes after submission for approval
    if (session.session_status !== 'DRAFT') {
      throw new AppError(409, 'Listings can only be added to draft sessions');
    }

    // Compare exact numeric values in PostgreSQL
    const priceResult = await client.query(
      `SELECT
         ($1::numeric > $2::numeric) AS price_valid`,
      [starting_price, session.deposit_amount],
    );

    if (!priceResult.rows[0].price_valid) {
      throw new AppError(
        400,
        'Starting price must be greater than the deposit amount',
      );
    }

    const lotResult = await client.query(
      `SELECT *
       FROM lot
       WHERE lot_id = $1
       FOR UPDATE`,
      [lot_id],
    );

    if (lotResult.rows.length === 0) {
      throw new AppError(404, 'Lot not found');
    }

    const lot = lotResult.rows[0];

    if (lot.lot_status !== 'AVAILABLE') {
      throw new AppError(409, 'Lot is not available for listing');
    }

    const listingResult = await client.query(
      `INSERT INTO auction_listing (
         starting_price,
         min_bid_increment,
         lot_id,
         session_id
       )
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (lot_id)
       WHERE listing_status IN (
         'SCHEDULED',
         'LIVE',
         'PENDING_APPROVAL',
         'AWAITING_DOWN_PAYMENT',
         'AWAITING_FINAL_PAYMENT',
         'PAID'
       )
       DO NOTHING
       RETURNING *`,
      [starting_price, min_bid_increment, lot_id, sessionId],
    );

    if (listingResult.rows.length === 0) {
      throw new AppError(409, 'Lot already has an active or paid listing');
    }

    await client.query(
      `UPDATE lot
       SET lot_status = 'LISTED'
       WHERE lot_id = $1`,
      [lot_id],
    );

    return listingResult.rows[0];
  });
}

// ==========================================
// 4. Read Sessions
// ==========================================

async function readSessions(role, userId = null, sessionId = null) {
  const result = await pool.query(
    `SELECT
       s.*,
       COALESCE(
         (
           SELECT jsonb_agg(
             jsonb_build_object(
               'listing_id', al.listing_id::text,
               'lot_id', al.lot_id::text,
               'lot_type', l.lot_type,
               'starting_price', al.starting_price::text,
               'min_bid_increment', al.min_bid_increment::text,
               'listing_status', al.listing_status
             )
             ORDER BY al.listing_id
           )
           FROM auction_listing al
           JOIN lot l ON l.lot_id = al.lot_id
           WHERE al.session_id = s.session_id
           AND (
             $1::text <> 'PUBLIC'
             OR al.listing_status IN ('SCHEDULED', 'LIVE')
           )
         ),
         '[]'::jsonb
       ) AS listings
     FROM auction_session s
     WHERE (
       $1::text = 'ADMIN'
       OR (
         $1::text = 'SELLER'
         AND s.seller_id = $2::bigint
       )
       OR (
         $1::text = 'PUBLIC'
         AND s.session_status IN ('SCHEDULED', 'LIVE')
       )
     )
     AND (
       $3::bigint IS NULL
       OR s.session_id = $3::bigint
     )
     ORDER BY s.start_time, s.session_id`,
    [role, userId, sessionId],
  );

  return result.rows;
}

export async function listPublicSessions() {
  return readSessions('PUBLIC');
}

export async function getPublicSession(sessionId) {
  const sessions = await readSessions('PUBLIC', null, sessionId);

  if (sessions.length === 0) {
    throw new AppError(404, 'Auction session not found');
  }

  return sessions[0];
}

export async function listManagedSessions(user) {
  return readSessions(user.userRole, user.userId);
}

export async function getManagedSession(user, sessionId) {
  const sessions = await readSessions(user.userRole, user.userId, sessionId);

  if (sessions.length === 0) {
    throw new AppError(404, 'Auction session not found');
  }

  return sessions[0];
}

// ==========================================
// 5. Submit Session for Approval
// ==========================================

export async function submitAuctionSession(sellerId, sessionId) {
  return withTransaction(async (client) => {
    const session = await lockSession(client, sessionId);

    ensureOwner(session, sellerId);

    if (session.session_status !== 'DRAFT') {
      throw new AppError(409, 'Only draft sessions can be submitted');
    }

    if (new Date(session.start_time) <= new Date()) {
      throw new AppError(409, 'Session start time has already passed');
    }

    const listingResult = await client.query(
      `SELECT 1
       FROM auction_listing
       WHERE session_id = $1
       AND listing_status = 'SCHEDULED'
       LIMIT 1`,
      [sessionId],
    );

    if (listingResult.rows.length === 0) {
      throw new AppError(409, 'Session must contain at least one listing');
    }

    return updateSessionStatus(client, sessionId, 'PENDING_APPROVAL');
  });
}

// ==========================================
// 6. Admin Approval
// ==========================================

export async function approveAuctionSession(adminId, sessionId) {
  return withTransaction(async (client) => {
    const session = await lockSession(client, sessionId);

    if (session.session_status !== 'PENDING_APPROVAL') {
      throw new AppError(409, 'Session is not pending approval');
    }

    if (new Date(session.start_time) <= new Date()) {
      throw new AppError(409, 'Session start time has already passed');
    }

    const listingResult = await client.query(
      `SELECT 1
       FROM auction_listing
       WHERE session_id = $1
       AND listing_status = 'SCHEDULED'
       LIMIT 1`,
      [sessionId],
    );

    if (listingResult.rows.length === 0) {
      throw new AppError(409, 'Session must contain at least one listing');
    }

    const updatedSession = await updateSessionStatus(
      client,
      sessionId,
      'SCHEDULED',
    );

    await writeSessionLog(
      client,
      sessionId,
      'PENDING_APPROVAL',
      'SCHEDULED',
      'SESSION_APPROVED',
      adminId,
    );

    return updatedSession;
  });
}

// ==========================================
// 7. Admin Cancellation
// ==========================================

export async function cancelAuctionSession(adminId, sessionId) {
  return withTransaction(async (client) => {
    const session = await lockSession(client, sessionId);

    const allowedStatuses = ['SCHEDULED', 'LIVE', 'SUSPENDED'];

    if (!allowedStatuses.includes(session.session_status)) {
      throw new AppError(
        409,
        'Session cannot be cancelled in its current state',
      );
    }

    // Protect inconsistent or unfinished payment records
    const paymentCheck = await client.query(
      `SELECT (
         EXISTS (
           SELECT 1
           FROM payment p
           WHERE p.session_id = $1
           AND p.payment_type = 'DEPOSIT'
           AND (
             p.payment_status = 'PENDING'
             OR (
               p.payment_status = 'PAID'
               AND NOT EXISTS (
                 SELECT 1
                 FROM participates_in pi
                 WHERE pi.session_id = p.session_id
                 AND pi.bidder_id = p.bidder_id
               )
             )
           )
         )
         OR EXISTS (
           SELECT 1
           FROM participates_in pi
           WHERE pi.session_id = $1
           AND pi.refund_status = 'HELD'
           AND NOT EXISTS (
             SELECT 1
             FROM payment p
             WHERE p.session_id = pi.session_id
             AND p.bidder_id = pi.bidder_id
             AND p.payment_type = 'DEPOSIT'
             AND p.payment_status = 'PAID'
           )
         )
       ) AS invalid_payment_state`,
      [sessionId],
    );

    if (paymentCheck.rows[0].invalid_payment_state) {
      throw new AppError(
        409,
        'Session contains unfinished or inconsistent deposits',
      );
    }

    // Protect listings that have entered settlement
    const invalidListings = await client.query(
      `SELECT 1
       FROM auction_listing
       WHERE session_id = $1
       AND listing_status NOT IN (
         'SCHEDULED',
         'LIVE',
         'CANCELLED'
       )
       LIMIT 1`,
      [sessionId],
    );

    if (invalidListings.rows.length > 0) {
      throw new AppError(
        409,
        'Session contains listings that cannot be cancelled',
      );
    }

    // Lock affected lots
    await client.query(
      `SELECT l.lot_id
       FROM lot l
       JOIN auction_listing al
         ON al.lot_id = l.lot_id
       WHERE al.session_id = $1
       AND al.listing_status IN ('SCHEDULED', 'LIVE')
       ORDER BY l.lot_id
       FOR UPDATE OF l`,
      [sessionId],
    );

    // Cancel the listings without deleting their history
    const cancelledListings = await client.query(
      `UPDATE auction_listing
       SET listing_status = 'CANCELLED'
       WHERE session_id = $1
       AND listing_status IN ('SCHEDULED', 'LIVE')
       RETURNING lot_id`,
      [sessionId],
    );

    const lotIds = cancelledListings.rows.map((listing) => listing.lot_id);

    // Release the affected lots
    if (lotIds.length > 0) {
      await client.query(
        `UPDATE lot l
         SET lot_status = 'AVAILABLE'
         WHERE l.lot_id = ANY($1::bigint[])
         AND l.lot_status = 'LISTED'
         AND NOT EXISTS (
           SELECT 1
           FROM auction_listing al
           WHERE al.lot_id = l.lot_id
           AND al.listing_status IN (
             'SCHEDULED',
             'LIVE',
             'PENDING_APPROVAL',
             'AWAITING_DOWN_PAYMENT',
             'AWAITING_FINAL_PAYMENT',
             'PAID'
           )
         )`,
        [lotIds],
      );
    }

    // Enable deposit refunds
    await client.query(
      `UPDATE participates_in
       SET refund_status = 'ELIGIBLE'
       WHERE session_id = $1
       AND refund_status = 'HELD'`,
      [sessionId],
    );

    const updatedSession = await updateSessionStatus(
      client,
      sessionId,
      'CANCELLED',
    );

    // Record who cancelled the session
    await writeSessionLog(
      client,
      sessionId,
      session.session_status,
      'CANCELLED',
      'SESSION_CANCELLED',
      adminId,
    );

    return updatedSession;
  });
}

// ==========================================
// 8. Automatic Session Opening
// ==========================================

export async function openDueSessions() {
  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT s.session_id
       FROM auction_session s
       WHERE s.session_status = 'SCHEDULED'
       AND s.start_time <= NOW()
       AND s.end_time > NOW()
       AND EXISTS (
         SELECT 1
         FROM auction_listing al
         WHERE al.session_id = s.session_id
         AND al.listing_status = 'SCHEDULED'
       )
       AND NOT EXISTS (
         SELECT 1
         FROM auction_listing al
         WHERE al.session_id = s.session_id
         AND al.listing_status NOT IN (
           'SCHEDULED',
           'CANCELLED'
         )
       )
       ORDER BY s.session_id
       LIMIT 50
       FOR UPDATE SKIP LOCKED`,
    );

    const openedSessionIds = [];

    for (const session of result.rows) {
      const sessionId = session.session_id;

      await updateSessionStatus(client, sessionId, 'LIVE');

      await client.query(
        `UPDATE auction_listing
         SET listing_status = 'LIVE'
         WHERE session_id = $1
         AND listing_status = 'SCHEDULED'`,
        [sessionId],
      );

      await writeSessionLog(
        client,
        sessionId,
        'SCHEDULED',
        'LIVE',
        'SESSION_OPENED',
      );

      openedSessionIds.push(sessionId);
    }

    return openedSessionIds;
  });
}
