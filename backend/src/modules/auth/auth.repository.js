import { pool } from '../../db/pool.js';

/**
 * Maps a joined user/bidder row into the safe camelCase shape exposed on
 * `req.user` and auth responses. Note: `pg` returns BIGINT `userId` as a string
 * and `taxCardExpiryDate` is formatted in SQL as `YYYY-MM-DD`.
 */
function mapUserRow(row) {
  const user = {
    userId: row.user_id,
    email: row.email,
    username: row.username,
    userRole: row.user_role,
    accountStatus: row.account_status,
  };

  if (row.user_role === 'BIDDER') {
    user.bidderType = row.bidder_type;
    user.verificationStatus = row.verification_status;
    if (row.bidder_type === 'DEALER') {
      user.taxCardExpiryDate = row.tax_card_expiry_date;
    }
  }

  return user;
}

// --- Sessions ---

/**
 * Inserts a new opaque server-side session row.
 */
export async function createSession(
  { sessionId, secretHash, csrfToken, userId, absoluteTimeoutHours },
  client = pool,
) {
  const { rows } = await client.query(
    `INSERT INTO user_sessions (
       session_id, secret_hash, csrf_token, user_id, expires_at
     )
     VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))
     RETURNING session_id, user_id, created_at, last_active_at, expires_at`,
    [sessionId, secretHash, csrfToken, userId, absoluteTimeoutHours],
  );

  const row = rows[0];
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at,
    expiresAt: row.expires_at,
  };
}

/**
 * Fetches a session joined with live user/bidder fields.
 *
 * Expiry and write-throttle flags are evaluated against PostgreSQL `now()` so
 * the database clock is the single source of truth for session timeouts.
 */
export async function findSessionWithUser(
  sessionId,
  { idleTimeoutMinutes, writeThrottleIntervalSeconds },
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT
       s.session_id,
       s.secret_hash,
       s.csrf_token,
       (s.expires_at <= now()) AS is_absolute_expired,
       (s.last_active_at < now() - make_interval(mins => $2)) AS is_idle_expired,
       (s.last_active_at <= now() - make_interval(secs => $3)) AS should_update_last_active,
       u.user_id,
       u.email,
       u.username,
       u.user_role,
       u.account_status,
       b.bidder_type,
       b.verification_status,
       to_char(db.tax_card_expiry_date, 'YYYY-MM-DD') AS tax_card_expiry_date
     FROM user_sessions s
     INNER JOIN users u ON u.user_id = s.user_id
     LEFT JOIN bidder b ON b.user_id = u.user_id
     LEFT JOIN dealer_bidder db ON db.user_id = b.user_id
     WHERE s.session_id = $1`,
    [sessionId, idleTimeoutMinutes, writeThrottleIntervalSeconds],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    sessionId: row.session_id,
    secretHash: row.secret_hash,
    csrfToken: row.csrf_token,
    isAbsoluteExpired: row.is_absolute_expired,
    isIdleExpired: row.is_idle_expired,
    shouldUpdateLastActive: row.should_update_last_active,
    user: mapUserRow(row),
  };
}

export async function updateSessionLastActive(sessionId, client = pool) {
  await client.query(
    `UPDATE user_sessions
     SET last_active_at = now()
     WHERE session_id = $1`,
    [sessionId],
  );
}

export async function deleteSessionById(sessionId, client = pool) {
  await client.query(`DELETE FROM user_sessions WHERE session_id = $1`, [
    sessionId,
  ]);
}

export async function deleteSessionsByUserId(userId, client = pool) {
  await client.query(`DELETE FROM user_sessions WHERE user_id = $1`, [userId]);
}

/**
 * Deletes login sessions that authenticate would already reject (absolute or
 * idle timeout, same rules as findSessionWithUser). Returns the number removed.
 */
export async function deleteExpiredSessions(idleTimeoutMinutes, client = pool) {
  const { rowCount } = await client.query(
    `DELETE FROM user_sessions
     WHERE expires_at <= now()
        OR last_active_at < now() - make_interval(mins => $1)`,
    [idleTimeoutMinutes],
  );
  return rowCount;
}

// --- Users & Bidder Profiles ---

/**
 * Looks up a user for login by normalized lowercase email, returning both the
 * stored Argon2id hash (for verification only) and the safe `user` object.
 */
export async function findUserForLoginByEmail(normalizedEmail, client = pool) {
  const { rows } = await client.query(
    `SELECT
       u.user_id,
       u.email,
       u.username,
       u.password,
       u.user_role,
       u.account_status,
       b.bidder_type,
       b.verification_status,
       to_char(db.tax_card_expiry_date, 'YYYY-MM-DD') AS tax_card_expiry_date
     FROM users u
     LEFT JOIN bidder b ON b.user_id = u.user_id
     LEFT JOIN dealer_bidder db ON db.user_id = b.user_id
     WHERE LOWER(u.email) = $1`,
    [normalizedEmail],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    passwordHash: row.password,
    user: mapUserRow(row),
  };
}

export async function insertUser(
  { userRole, email, username, passwordHash, accountStatus = 'ACTIVE' },
  client = pool,
) {
  const { rows } = await client.query(
    `INSERT INTO users (user_role, email, username, password, account_status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id, user_role, email, username, account_status`,
    [userRole, email, username, passwordHash, accountStatus],
  );

  const row = rows[0];
  return {
    userId: row.user_id,
    userRole: row.user_role,
    email: row.email,
    username: row.username,
    accountStatus: row.account_status,
  };
}

export async function insertBidder(
  { userId, bidderType, verificationStatus = 'PENDING' },
  client = pool,
) {
  const { rows } = await client.query(
    `INSERT INTO bidder (user_id, user_role, bidder_type, verification_status)
     VALUES ($1, 'BIDDER', $2, $3)
     RETURNING user_id, bidder_type, verification_status`,
    [userId, bidderType, verificationStatus],
  );

  const row = rows[0];
  return {
    userId: row.user_id,
    bidderType: row.bidder_type,
    verificationStatus: row.verification_status,
  };
}

export async function insertIndividualBidder(
  { userId, fname, minit = null, lname, nationalId },
  client = pool,
) {
  await client.query(
    `INSERT INTO individual_bidder (
       user_id, bidder_type, fname, minit, lname, national_id
     )
     VALUES ($1, 'INDIVIDUAL', $2, $3, $4, $5)`,
    [userId, fname, minit, lname, nationalId],
  );
}

export async function insertDealerBidder(
  {
    userId,
    companyName,
    commercialRegisterNo,
    taxRegisterNo,
    taxCardExpiryDate,
  },
  client = pool,
) {
  await client.query(
    `INSERT INTO dealer_bidder (
       user_id, bidder_type, company_name, commercial_register_no, tax_register_no, tax_card_expiry_date
     )
     VALUES ($1, 'DEALER', $2, $3, $4, $5)`,
    [
      userId,
      companyName,
      commercialRegisterNo,
      taxRegisterNo,
      taxCardExpiryDate,
    ],
  );
}

export async function updateUserPassword(userId, passwordHash, client = pool) {
  await client.query(`UPDATE users SET password = $2 WHERE user_id = $1`, [
    userId,
    passwordHash,
  ]);
}

export async function findUserPasswordById(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT user_id, email, username, password
     FROM users
     WHERE user_id = $1`,
    [userId],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    userId: row.user_id,
    email: row.email,
    username: row.username,
    passwordHash: row.password,
  };
}

// --- Admin Bootstrap ---

export async function insertAdmin(
  { userId, fname, minit = null, lname, nationalId, department },
  client = pool,
) {
  await client.query(
    `INSERT INTO admin (
       user_id, user_role, fname, minit, lname, national_id, department
     )
     VALUES ($1, 'ADMIN', $2, $3, $4, $5, $6)`,
    [userId, fname, minit, lname, nationalId, department],
  );
}

export async function insertBootstrapAdminAuditLog(
  { targetUserId, description = 'Initial admin account bootstrapped via CLI' },
  client = pool,
) {
  const auditRes = await client.query(
    `INSERT INTO audit_log (
       log_type, actor_type, action_type, action_description, admin_id
     )
     VALUES ('USER', 'SYSTEM', 'BOOTSTRAP_ADMIN', $1, NULL)
     RETURNING log_id`,
    [description],
  );
  const logId = auditRes.rows[0].log_id;

  await client.query(
    `INSERT INTO user_log (
       log_id, log_type, previous_account_status, new_account_status, target_user_id
     )
     VALUES ($1, 'USER', NULL, 'ACTIVE', $2)`,
    [logId, targetUserId],
  );

  return { logId };
}
