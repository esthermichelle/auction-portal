import { BIDDER_TYPES, USER_ROLES } from '../../config/constants.js';
import { pool } from '../../db/pool.js';

// Explicit column list so `users.password` is never selected. Each subtype table
// is 1-to-0..1 on `user_id` PK, so these LEFT JOINs never duplicate rows.
const USER_PROFILE_SELECT_FROM = `
  SELECT
    u.user_id,
    u.email,
    u.username,
    u.user_role,
    u.account_status,
    u.created_at,
    a.fname AS admin_fname,
    a.minit AS admin_minit,
    a.lname AS admin_lname,
    a.national_id AS admin_national_id,
    a.department AS admin_department,
    s.fname AS seller_fname,
    s.minit AS seller_minit,
    s.lname AS seller_lname,
    s.national_id AS seller_national_id,
    s.department AS seller_department,
    s.employee_code AS seller_employee_code,
    b.bidder_type,
    b.verification_status,
    ib.fname AS individual_fname,
    ib.minit AS individual_minit,
    ib.lname AS individual_lname,
    ib.national_id AS individual_national_id,
    db.company_name,
    db.commercial_register_no,
    db.tax_register_no,
    to_char(db.tax_card_expiry_date, 'YYYY-MM-DD') AS tax_card_expiry_date
  FROM users u
  LEFT JOIN admin a ON a.user_id = u.user_id
  LEFT JOIN seller s ON s.user_id = u.user_id
  LEFT JOIN bidder b ON b.user_id = u.user_id
  LEFT JOIN individual_bidder ib ON ib.user_id = b.user_id
  LEFT JOIN dealer_bidder db ON db.user_id = b.user_id
`;

function mapUserProfileRow(row) {
  const user = {
    userId: row.user_id,
    email: row.email,
    username: row.username,
    userRole: row.user_role,
    accountStatus: row.account_status,
    createdAt: row.created_at,
  };

  if (row.user_role === USER_ROLES.ADMIN) {
    return {
      ...user,
      fname: row.admin_fname,
      minit: row.admin_minit,
      lname: row.admin_lname,
      nationalId: row.admin_national_id,
      department: row.admin_department,
    };
  }

  if (row.user_role === USER_ROLES.SELLER) {
    return {
      ...user,
      fname: row.seller_fname,
      minit: row.seller_minit,
      lname: row.seller_lname,
      nationalId: row.seller_national_id,
      department: row.seller_department,
      employeeCode: row.seller_employee_code,
    };
  }

  if (row.user_role === USER_ROLES.BIDDER) {
    const bidder = {
      ...user,
      bidderType: row.bidder_type,
      verificationStatus: row.verification_status,
    };

    if (row.bidder_type === BIDDER_TYPES.INDIVIDUAL) {
      return {
        ...bidder,
        fname: row.individual_fname,
        minit: row.individual_minit,
        lname: row.individual_lname,
        nationalId: row.individual_national_id,
      };
    }

    if (row.bidder_type === BIDDER_TYPES.DEALER) {
      return {
        ...bidder,
        companyName: row.company_name,
        commercialRegisterNo: row.commercial_register_no,
        taxRegisterNo: row.tax_register_no,
        taxCardExpiryDate: row.tax_card_expiry_date,
      };
    }

    return bidder;
  }

  return user;
}

// --- User Profile Reads ---

export async function findUserById(userId, client = pool) {
  const { rows } = await client.query(
    `${USER_PROFILE_SELECT_FROM}
     WHERE u.user_id = $1`,
    [userId],
  );

  const row = rows[0];
  return row ? mapUserProfileRow(row) : null;
}

export async function findLatestUserAuditDescription(
  userId,
  actionType,
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT a.action_description
     FROM audit_log a
     INNER JOIN user_log ul ON ul.log_id = a.log_id
     WHERE ul.target_user_id = $1
       AND a.action_type = $2
     ORDER BY a.action_timestamp DESC, a.log_id DESC
     LIMIT 1`,
    [userId, actionType],
  );

  return rows[0]?.action_description ?? null;
}

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

export async function findUsers(
  {
    userRole = null,
    accountStatus = null,
    verificationStatus = null,
    bidderType = null,
    search = null,
  },
  { limit, offset },
  client = pool,
) {
  const searchPattern = search ? `%${escapeLikePattern(search)}%` : null;

  // Count and page share a single statement snapshot, including empty pages.
  const { rows } = await client.query(
    `WITH filtered AS (
       ${USER_PROFILE_SELECT_FROM}
       WHERE ($1::text IS NULL OR u.user_role = $1)
         AND ($2::text IS NULL OR u.account_status = $2)
         AND ($3::text IS NULL OR b.verification_status = $3)
         AND ($4::text IS NULL OR b.bidder_type = $4)
         AND (
           $5::text IS NULL
           OR u.email ILIKE $5 ESCAPE '\\'
           OR u.username ILIKE $5 ESCAPE '\\'
           OR COALESCE(a.fname, s.fname, ib.fname) ILIKE $5 ESCAPE '\\'
           OR COALESCE(a.lname, s.lname, ib.lname) ILIKE $5 ESCAPE '\\'
           OR db.company_name ILIKE $5 ESCAPE '\\'
         )
     ), page AS (
       SELECT *
       FROM filtered
       ORDER BY created_at DESC, user_id DESC
       LIMIT $6 OFFSET $7::bigint
     )
     SELECT totals.total_items, p.*
     FROM (SELECT COUNT(*) AS total_items FROM filtered) totals
     LEFT JOIN page p ON TRUE
     ORDER BY p.created_at DESC, p.user_id DESC`,
    [
      userRole,
      accountStatus,
      verificationStatus,
      bidderType,
      searchPattern,
      limit,
      offset,
    ],
  );

  return {
    totalItems: Number(rows[0].total_items),
    items: rows.filter((row) => row.user_id !== null).map(mapUserProfileRow),
  };
}

// --- Staff Subtype Writes ---

export async function insertSeller(
  { userId, fname, minit = null, lname, nationalId, department, employeeCode },
  client = pool,
) {
  await client.query(
    `INSERT INTO seller (
       user_id, user_role, fname, minit, lname, national_id, department, employee_code
     )
     VALUES ($1, 'SELLER', $2, $3, $4, $5, $6, $7)`,
    [userId, fname, minit, lname, nationalId, department, employeeCode],
  );
}

// --- Status & Verification Locks / Updates ---

export async function lockUserById(userId, client) {
  const { rows } = await client.query(
    `SELECT user_id, user_role, account_status
     FROM users
     WHERE user_id = $1
     FOR UPDATE`,
    [userId],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    userId: row.user_id,
    userRole: row.user_role,
    accountStatus: row.account_status,
  };
}

export async function findBidderVerificationState(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT
       b.user_id,
       b.bidder_type,
       b.verification_status,
       to_char(db.tax_card_expiry_date, 'YYYY-MM-DD') AS tax_card_expiry_date,
       (db.tax_card_expiry_date < (now() AT TIME ZONE 'UTC')::date) AS is_tax_card_expired
     FROM bidder b
     LEFT JOIN dealer_bidder db ON db.user_id = b.user_id
     WHERE b.user_id = $1`,
    [userId],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    userId: row.user_id,
    bidderType: row.bidder_type,
    verificationStatus: row.verification_status,
    taxCardExpiryDate: row.tax_card_expiry_date,
    isTaxCardExpired: Boolean(row.is_tax_card_expired),
  };
}

export async function updateUserAccountStatus(userId, accountStatus, client) {
  await client.query(
    `UPDATE users
     SET account_status = $2
     WHERE user_id = $1`,
    [userId, accountStatus],
  );
}

export async function updateBidderVerificationStatus(
  userId,
  verificationStatus,
  client,
) {
  await client.query(
    `UPDATE bidder
     SET verification_status = $2
     WHERE user_id = $1`,
    [userId, verificationStatus],
  );
}

export async function updateIndividualBidderDetails(
  { userId, fname, minit = null, lname, nationalId },
  client,
) {
  await client.query(
    `UPDATE individual_bidder
     SET fname = $2, minit = $3, lname = $4, national_id = $5
     WHERE user_id = $1`,
    [userId, fname, minit, lname, nationalId],
  );
}

export async function updateDealerBidderDetails(
  {
    userId,
    companyName,
    commercialRegisterNo,
    taxRegisterNo,
    taxCardExpiryDate,
  },
  client,
) {
  await client.query(
    `UPDATE dealer_bidder
     SET
       company_name = $2,
       commercial_register_no = $3,
       tax_register_no = $4,
       tax_card_expiry_date = $5
     WHERE user_id = $1`,
    [
      userId,
      companyName,
      commercialRegisterNo,
      taxRegisterNo,
      taxCardExpiryDate,
    ],
  );
}
