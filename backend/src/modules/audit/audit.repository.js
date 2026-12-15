import { AUDIT_LOG_TYPES } from '../../config/constants.js';
import { pool } from '../../db/pool.js';

const AUDIT_LOG_SELECT_FROM = `
  SELECT
    a.log_id,
    a.log_type,
    a.actor_type,
    a.action_type,
    a.action_timestamp,
    a.action_description,
    a.admin_id,
    actor_u.email AS actor_email,
    actor_u.username AS actor_username,
    actor_a.fname AS actor_fname,
    actor_a.minit AS actor_minit,
    actor_a.lname AS actor_lname,
    actor_a.department AS actor_department,
    ul.target_user_id,
    ul.previous_account_status,
    ul.new_account_status,
    target_u.email AS target_user_email,
    target_u.username AS target_user_username,
    target_u.user_role AS target_user_role,
    target_u.account_status AS target_user_account_status,
    sl.session_id,
    sl.previous_session_status,
    sl.new_session_status,
    target_s.session_type AS target_session_type,
    target_s.session_status AS target_session_status,
    target_s.seller_id AS target_session_seller_id,
    target_s.start_time AS target_session_start_time,
    target_s.end_time AS target_session_end_time
  FROM audit_log a
  LEFT JOIN users actor_u ON actor_u.user_id = a.admin_id
  LEFT JOIN admin actor_a ON actor_a.user_id = a.admin_id
  LEFT JOIN user_log ul ON ul.log_id = a.log_id
  LEFT JOIN users target_u ON target_u.user_id = ul.target_user_id
  LEFT JOIN session_log sl ON sl.log_id = a.log_id
  LEFT JOIN auction_session target_s ON target_s.session_id = sl.session_id
`;

function assertTransactionClient(client) {
  // Guardrail 3: audit writes must commit or roll back inside the caller's
  // transaction, so refuse omitted clients or the shared pool.
  if (!client || client === pool || typeof client.query !== 'function') {
    throw new TypeError(
      'Audit log writes require an active PostgreSQL transaction client',
    );
  }
}

function mapAuditLogRow(row) {
  return {
    logId: row.log_id,
    logType: row.log_type,
    actorType: row.actor_type,
    actionType: row.action_type,
    actionTimestamp: row.action_timestamp,
    actionDescription: row.action_description,
    adminId: row.admin_id,
    actorAdmin: row.admin_id
      ? {
          userId: row.admin_id,
          email: row.actor_email,
          username: row.actor_username,
          fname: row.actor_fname,
          minit: row.actor_minit,
          lname: row.actor_lname,
          department: row.actor_department,
        }
      : null,
    userLog:
      row.log_type === AUDIT_LOG_TYPES.USER
        ? {
            targetUserId: row.target_user_id,
            previousAccountStatus: row.previous_account_status,
            newAccountStatus: row.new_account_status,
            targetUser: {
              userId: row.target_user_id,
              email: row.target_user_email,
              username: row.target_user_username,
              userRole: row.target_user_role,
              accountStatus: row.target_user_account_status,
            },
          }
        : null,
    sessionLog:
      row.log_type === AUDIT_LOG_TYPES.SESSION
        ? {
            sessionId: row.session_id,
            previousSessionStatus: row.previous_session_status,
            newSessionStatus: row.new_session_status,
            session: {
              sessionId: row.session_id,
              sessionType: row.target_session_type,
              sessionStatus: row.target_session_status,
              sellerId: row.target_session_seller_id,
              startTime: row.target_session_start_time,
              endTime: row.target_session_end_time,
            },
          }
        : null,
  };
}

function buildAuditFilterWhere(filters) {
  const conditions = [];
  const params = [];

  const addCondition = (clauseTemplate, value) => {
    if (value === undefined) {
      return;
    }
    params.push(value);
    conditions.push(clauseTemplate.replace('?', `$${params.length}`));
  };

  addCondition('a.log_type = ?', filters.logType);
  addCondition('a.actor_type = ?', filters.actorType);
  addCondition('a.action_type = ?', filters.actionType);
  addCondition('a.admin_id = ?', filters.adminId);
  addCondition('ul.target_user_id = ?', filters.targetUserId);
  addCondition('sl.session_id = ?', filters.sessionId);
  addCondition('a.action_timestamp >= ?::timestamptz', filters.from);
  addCondition('a.action_timestamp <= ?::timestamptz', filters.to);

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereSql, params };
}

// --- Transactional Audit Writers ---

/**
 * Inserts an `audit_log` parent (`log_type = 'USER'`) and matching `user_log`
 * child row using the caller's active transaction client.
 */
export async function insertUserAuditLog(
  {
    actorType,
    actionType,
    adminId = null,
    actionDescription = null,
    targetUserId,
    previousAccountStatus = null,
    newAccountStatus = null,
  },
  client,
) {
  assertTransactionClient(client);

  const auditRes = await client.query(
    `INSERT INTO audit_log (
       log_type, actor_type, action_type, action_description, admin_id
     )
     VALUES ($1, $2, $3, $4, $5)
     RETURNING
       log_id,
       log_type,
       actor_type,
       action_type,
       action_timestamp,
       action_description,
       admin_id`,
    [AUDIT_LOG_TYPES.USER, actorType, actionType, actionDescription, adminId],
  );
  const auditRow = auditRes.rows[0];

  const childRes = await client.query(
    `INSERT INTO user_log (
       log_id, log_type, previous_account_status, new_account_status, target_user_id
     )
     VALUES ($1, $2, $3, $4, $5)
     RETURNING previous_account_status, new_account_status, target_user_id`,
    [
      auditRow.log_id,
      AUDIT_LOG_TYPES.USER,
      previousAccountStatus,
      newAccountStatus,
      targetUserId,
    ],
  );
  const childRow = childRes.rows[0];

  return {
    logId: auditRow.log_id,
    logType: auditRow.log_type,
    actorType: auditRow.actor_type,
    actionType: auditRow.action_type,
    actionTimestamp: auditRow.action_timestamp,
    actionDescription: auditRow.action_description,
    adminId: auditRow.admin_id,
    targetUserId: childRow.target_user_id,
    previousAccountStatus: childRow.previous_account_status,
    newAccountStatus: childRow.new_account_status,
  };
}

/**
 * Inserts an `audit_log` parent (`log_type = 'SESSION'`) and matching
 * `session_log` child row using the caller's active transaction client.
 */
export async function insertSessionAuditLog(
  {
    actorType,
    actionType,
    adminId = null,
    actionDescription = null,
    sessionId,
    previousSessionStatus = null,
    newSessionStatus = null,
  },
  client,
) {
  assertTransactionClient(client);

  const auditRes = await client.query(
    `INSERT INTO audit_log (
       log_type, actor_type, action_type, action_description, admin_id
     )
     VALUES ($1, $2, $3, $4, $5)
     RETURNING
       log_id,
       log_type,
       actor_type,
       action_type,
       action_timestamp,
       action_description,
       admin_id`,
    [
      AUDIT_LOG_TYPES.SESSION,
      actorType,
      actionType,
      actionDescription,
      adminId,
    ],
  );
  const auditRow = auditRes.rows[0];

  const childRes = await client.query(
    `INSERT INTO session_log (
       log_id, log_type, previous_session_status, new_session_status, session_id
     )
     VALUES ($1, $2, $3, $4, $5)
     RETURNING previous_session_status, new_session_status, session_id`,
    [
      auditRow.log_id,
      AUDIT_LOG_TYPES.SESSION,
      previousSessionStatus,
      newSessionStatus,
      sessionId,
    ],
  );
  const childRow = childRes.rows[0];

  return {
    logId: auditRow.log_id,
    logType: auditRow.log_type,
    actorType: auditRow.actor_type,
    actionType: auditRow.action_type,
    actionTimestamp: auditRow.action_timestamp,
    actionDescription: auditRow.action_description,
    adminId: auditRow.admin_id,
    sessionId: childRow.session_id,
    previousSessionStatus: childRow.previous_session_status,
    newSessionStatus: childRow.new_session_status,
  };
}

// --- Audit Reads ---

export async function findAuditLogs(filters, { limit, offset }, client = pool) {
  const { whereSql, params } = buildAuditFilterWhere(filters);

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total_items
     FROM audit_log a
     LEFT JOIN user_log ul ON ul.log_id = a.log_id
     LEFT JOIN session_log sl ON sl.log_id = a.log_id
     ${whereSql}`,
    params,
  );
  const totalItems = countRes.rows[0].total_items;

  if (totalItems === 0) {
    return { items: [], totalItems: 0 };
  }

  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;
  const dataRes = await client.query(
    `${AUDIT_LOG_SELECT_FROM}
     ${whereSql}
     ORDER BY a.action_timestamp DESC, a.log_id DESC
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    [...params, limit, offset],
  );

  return {
    items: dataRes.rows.map(mapAuditLogRow),
    totalItems,
  };
}

export async function findAuditLogById(logId, client = pool) {
  const { rows } = await client.query(
    `${AUDIT_LOG_SELECT_FROM}
     WHERE a.log_id = $1`,
    [logId],
  );

  const row = rows[0];
  return row ? mapAuditLogRow(row) : null;
}

// items: array of mapped audit log objects
// each log object:
// {
//   logId,
//   ...
//   adminId,
//   actorAdmin: {      // null if actorType === 'SYSTEM'
//     userId,
//     ...
//     department,
//   },
//   userLog: {         // populated when logType === 'USER', otherwise null
//     targetUserId,
//     ...
//     targetUser: { userId, ..., accountStatus },
//   },
//   sessionLog: {      // populated when logType === 'SESSION', otherwise null
//     sessionId,
//     ....,
//     session: { sessionId, ..., endTime },
//   },
// }
