import { AppError } from '../../errors/AppError.js';
import * as repo from './audit.repository.js';

/**
 * Audit-log read rules: Admin-only access is enforced by the routes;
 * this layer validates filter combinations and shapes each row with
 * its subtype details.
 */

const SUBTYPES = ['user', 'session', 'win'];
const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

function badRequest(message, details) {
  return new AppError(400, message, details);
}

function toPositiveIntegerOrNull(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const n =
    typeof value === 'string' && /^\d+$/.test(value.trim())
      ? Number(value.trim())
      : value;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function parseTimestamp(value, field, details) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    details.push({
      path: field,
      message: `${field} must be a valid timestamp`,
    });
    return undefined;
  }
  return date.toISOString();
}

function shapeRow(row) {
  const base = {
    log_id: row.log_id,
    log_type: row.log_type,
    actor_type: row.actor_type,
    action_type: row.action_type,
    action_timestamp: row.action_timestamp,
    action_description: row.action_description,
    admin_id: row.admin_id,
    subtype: row.subtype,
    user_log: null,
    session_log: null,
    win_log: null,
  };

  if (row.subtype === 'user') {
    base.user_log = {
      target_user_id: row.target_user_id,
      previous_account_status: row.previous_account_status,
      new_account_status: row.new_account_status,
    };
  } else if (row.subtype === 'session') {
    base.session_log = {
      session_id: row.session_log_session_id,
      previous_session_status: row.previous_session_status,
      new_session_status: row.new_session_status,
    };
  }

  return base;
}

export async function listAuditLogs(query = {}) {
  const details = [];

  const adminId = toPositiveIntegerOrNull(query.admin_id ?? query.adminId);
  if (adminId === undefined) {
    details.push({
      path: 'admin_id',
      message: 'admin_id must be a positive integer',
    });
  }

  const actionType =
    typeof query.action_type === 'string' && query.action_type.trim()
      ? query.action_type.trim()
      : null;
  if (
    query.action_type !== undefined &&
    query.action_type !== null &&
    query.action_type !== '' &&
    actionType === null
  ) {
    details.push({
      path: 'action_type',
      message: 'action_type must be a non-empty string',
    });
  }

  const from = parseTimestamp(query.from, 'from', details);
  const to = parseTimestamp(query.to, 'to', details);
  if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
    details.push({
      path: 'from',
      message: 'from must be earlier than or equal to to',
    });
  }

  let subtype = null;
  if (
    query.subtype !== undefined &&
    query.subtype !== null &&
    query.subtype !== ''
  ) {
    subtype = String(query.subtype).trim().toLowerCase();
    if (!SUBTYPES.includes(subtype)) {
      details.push({
        path: 'subtype',
        message: `subtype must be one of: ${SUBTYPES.join(', ')}`,
      });
    }
  }

  let limit = DEFAULT_LIMIT;
  if (query.limit !== undefined && query.limit !== null && query.limit !== '') {
    const n = Number(query.limit);
    if (!Number.isSafeInteger(n) || n < 1) {
      details.push({
        path: 'limit',
        message: 'limit must be a positive integer',
      });
    } else {
      limit = Math.min(n, MAX_LIMIT);
    }
  }

  let offset = 0;
  if (
    query.offset !== undefined &&
    query.offset !== null &&
    query.offset !== ''
  ) {
    const n = Number(query.offset);
    if (!Number.isSafeInteger(n) || n < 0) {
      details.push({
        path: 'offset',
        message: 'offset must be a non-negative integer',
      });
    } else {
      offset = n;
    }
  }

  if (details.length > 0) {
    throw badRequest('Validation failed', details);
  }

  const { rows, total } = await repo.listAuditLogs(null, {
    adminId,
    actionType,
    from,
    to,
    subtype,
    limit,
    offset,
  });

  return {
    audit_logs: rows.map(shapeRow),
    pagination: { limit, offset, total },
  };
}

export async function getAuditLog(logId) {
  const row = await repo.findAuditLogById(null, logId);
  if (!row) {
    throw new AppError(404, 'Audit log not found');
  }
  return shapeRow(row);
}
