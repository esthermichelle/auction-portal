import { pool } from '../../db/pool.js';

/**
 * Audit-log read persistence (SQL only). This module is read-only:
 * audit rows are written by the features that cause the audited action.
 *
 * Schema notes (migrations/1797025308718_initial-schema.sql on main):
 * - `audit_log.log_type` is USER | SESSION; subtypes live in
 *   `user_log` / `session_log`, joined on `log_id` (exactly one subtype
 *   per row, enforced by the polymorphic FKs).
 * - There is **no `win_log` table** and no WIN log_type yet, so the
 *   `win` subtype filter always matches nothing today.
 */

const SELECT_COLUMNS = `
  a.log_id,
  a.log_type,
  a.actor_type,
  a.action_type,
  a.action_timestamp,
  a.action_description,
  a.admin_id,
  CASE
    WHEN ul.log_id IS NOT NULL THEN 'user'
    WHEN sl.log_id IS NOT NULL THEN 'session'
    ELSE NULL
  END AS subtype,
  ul.target_user_id,
  ul.previous_account_status,
  ul.new_account_status,
  sl.session_id AS session_log_session_id,
  sl.previous_session_status,
  sl.new_session_status
`;

function buildWhere(filters) {
  const clauses = [];
  const values = [];

  if (filters.adminId !== undefined && filters.adminId !== null) {
    values.push(filters.adminId);
    clauses.push(`a.admin_id = $${values.length}`);
  }
  if (filters.actionType) {
    values.push(filters.actionType);
    clauses.push(`a.action_type = $${values.length}`);
  }
  if (filters.from) {
    values.push(filters.from);
    clauses.push(`a.action_timestamp >= $${values.length}`);
  }
  if (filters.to) {
    values.push(filters.to);
    clauses.push(`a.action_timestamp <= $${values.length}`);
  }
  if (filters.subtype === 'user') {
    clauses.push('ul.log_id IS NOT NULL');
  } else if (filters.subtype === 'session') {
    clauses.push('sl.log_id IS NOT NULL');
  } else if (filters.subtype === 'win') {
    // No win_log table exists in the current schema.
    clauses.push('FALSE');
  }

  return {
    text: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    values,
  };
}

export async function listAuditLogs(dbOrClient, filters) {
  const db = dbOrClient ?? pool;
  const where = buildWhere(filters);
  const limit = filters.limit;
  const offset = filters.offset;

  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total
     FROM audit_log a
     LEFT JOIN user_log ul ON ul.log_id = a.log_id
     LEFT JOIN session_log sl ON sl.log_id = a.log_id
     ${where.text}`,
    where.values,
  );

  const { rows } = await db.query(
    `SELECT ${SELECT_COLUMNS}
     FROM audit_log a
     LEFT JOIN user_log ul ON ul.log_id = a.log_id
     LEFT JOIN session_log sl ON sl.log_id = a.log_id
     ${where.text}
     ORDER BY a.action_timestamp DESC, a.log_id DESC
     LIMIT $${where.values.length + 1}
     OFFSET $${where.values.length + 2}`,
    [...where.values, limit, offset],
  );

  return { rows, total: countRows[0].total };
}

export async function findAuditLogById(dbOrClient, logId) {
  const db = dbOrClient ?? pool;
  const { rows } = await db.query(
    `SELECT ${SELECT_COLUMNS}
     FROM audit_log a
     LEFT JOIN user_log ul ON ul.log_id = a.log_id
     LEFT JOIN session_log sl ON sl.log_id = a.log_id
     WHERE a.log_id = $1`,
    [logId],
  );
  return rows[0] ?? null;
}
