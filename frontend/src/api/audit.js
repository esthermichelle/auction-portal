import { apiRequest } from './client.js';

// Mirrors backend/src/config/constants.js — do not invent additional values.
export const AUDIT_LOG_TYPE_VALUES = ['USER', 'SESSION'];
export const AUDIT_ACTOR_TYPE_VALUES = ['ADMIN', 'SYSTEM'];

export const USER_AUDIT_ACTION_VALUES = [
  'BOOTSTRAP_ADMIN',
  'CREATE_ADMIN',
  'CREATE_SELLER',
  'SUSPEND_USER',
  'REACTIVATE_USER',
  'BAN_USER',
  'RESTORE_BANNED_USER',
  'RESTORE_DEFAULTED_USER',
  'AUTO_DEFAULT_BIDDER',
  'APPROVE_BIDDER_VERIFICATION',
  'REJECT_BIDDER_VERIFICATION',
  'EXPIRE_DEALER_TAX_CARD',
  'REFUND_DEPOSIT',
];

export const SESSION_AUDIT_ACTION_VALUES = [
  'APPROVE_SESSION',
  'RETURN_SESSION_TO_DRAFT',
  'OPEN_SESSION',
  'SUSPEND_SESSION',
  'RESUME_SESSION',
  'EXTEND_SESSION',
  'CANCEL_SESSION',
  'CLOSE_SESSION',
];

export const AUDIT_ACTION_TYPE_VALUES = [
  ...USER_AUDIT_ACTION_VALUES,
  ...SESSION_AUDIT_ACTION_VALUES,
];

const FILTER_KEYS = [
  'logType',
  'actorType',
  'actionType',
  'adminId',
  'targetUserId',
  'sessionId',
  'from',
  'to',
];

/**
 * Convert a datetime-local value to the full ISO timestamp (with timezone)
 * the backend requires; pass value through when it is already ISO-like,
 * and drop empty/invalid values.
 */
export function toIsoTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const trimmed = value.trim();
  // datetime-local ('YYYY-MM-DDTHH:mm') has no timezone — convert via Date.
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

/** Build the query-string params for GET /api/audit-logs from UI filters. */
export function buildAuditLogsParams(filters = {}) {
  const params = {};

  if (filters.page !== undefined && filters.page !== '' && filters.page !== null) {
    params.page = String(filters.page);
  }
  if (filters.limit !== undefined && filters.limit !== '' && filters.limit !== null) {
    params.limit = String(filters.limit);
  }

  for (const key of FILTER_KEYS) {
    const raw = filters[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    if (key === 'from' || key === 'to') {
      const iso = toIsoTimestamp(String(raw));
      if (iso) params[key] = iso;
    } else {
      params[key] = String(raw).trim();
    }
  }

  return params;
}

export function buildAuditLogsQuery(filters = {}) {
  const search = new URLSearchParams(buildAuditLogsParams(filters));
  const query = search.toString();
  return query ? `?${query}` : '';
}

export async function fetchAuditLogs(filters = {}) {
  const body = await apiRequest(`/api/audit-logs${buildAuditLogsQuery(filters)}`);
  return {
    data: Array.isArray(body?.data) ? body.data : [],
    pagination: body?.pagination ?? {
      page: Number(filters.page) || 1,
      limit: Number(filters.limit) || 20,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    },
  };
}

export async function fetchAuditLogById(logId) {
  const body = await apiRequest(`/api/audit-logs/${encodeURIComponent(logId)}`);
  // Detail endpoint returns the { auditLog } envelope.
  return body?.auditLog ?? body;
}
