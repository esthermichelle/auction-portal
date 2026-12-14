import {
  AUDIT_ACTOR_TYPES,
  AUDIT_ACTOR_TYPE_VALUES,
  SESSION_AUDIT_ACTION_VALUES,
  SESSION_STATUS_VALUES,
  USER_ACCOUNT_STATUS_VALUES,
  USER_AUDIT_ACTION_VALUES,
} from '../../config/constants.js';
import { AppError } from '../../errors/AppError.js';
import { buildPaginationMeta } from '../../utils/common.schema.js';
import * as auditRepository from './audit.repository.js';

function isNullish(value) {
  return value === null || value === undefined;
}

function assertActorInvariant({ actorType, adminId }) {
  if (!AUDIT_ACTOR_TYPE_VALUES.includes(actorType)) {
    throw new TypeError(`Invalid audit actorType: ${actorType}`);
  }

  if (actorType === AUDIT_ACTOR_TYPES.ADMIN && isNullish(adminId)) {
    throw new TypeError('ADMIN audit logs require a non-null adminId');
  }

  if (actorType === AUDIT_ACTOR_TYPES.SYSTEM && !isNullish(adminId)) {
    throw new TypeError('SYSTEM audit logs must not include an adminId');
  }
}

function assertOptionalStatus(value, allowedValues, fieldName) {
  if (value !== null && value !== undefined && !allowedValues.includes(value)) {
    throw new TypeError(`Invalid ${fieldName}: ${value}`);
  }
}

/**
 * Validates actor/action invariants and inserts a `USER` audit entry using the
 * caller's active transaction client.
 */
export async function insertUserAuditLog(entry, client) {
  if (!entry || typeof entry !== 'object') {
    throw new TypeError('Audit log entry is required');
  }

  assertActorInvariant(entry);

  if (!USER_AUDIT_ACTION_VALUES.includes(entry.actionType)) {
    throw new TypeError(`Invalid user audit actionType: ${entry.actionType}`);
  }

  if (isNullish(entry.targetUserId)) {
    throw new TypeError('USER audit logs require targetUserId');
  }

  assertOptionalStatus(
    entry.previousAccountStatus,
    USER_ACCOUNT_STATUS_VALUES,
    'previousAccountStatus',
  );
  assertOptionalStatus(
    entry.newAccountStatus,
    USER_ACCOUNT_STATUS_VALUES,
    'newAccountStatus',
  );

  return auditRepository.insertUserAuditLog(entry, client);
}

/**
 * Validates actor/action invariants and inserts a `SESSION` audit entry using
 * the caller's active transaction client.
 */
export async function insertSessionAuditLog(entry, client) {
  if (!entry || typeof entry !== 'object') {
    throw new TypeError('Audit log entry is required');
  }

  assertActorInvariant(entry);

  if (!SESSION_AUDIT_ACTION_VALUES.includes(entry.actionType)) {
    throw new TypeError(
      `Invalid session audit actionType: ${entry.actionType}`,
    );
  }

  if (isNullish(entry.sessionId)) {
    throw new TypeError('SESSION audit logs require sessionId');
  }

  assertOptionalStatus(
    entry.previousSessionStatus,
    SESSION_STATUS_VALUES,
    'previousSessionStatus',
  );
  assertOptionalStatus(
    entry.newSessionStatus,
    SESSION_STATUS_VALUES,
    'newSessionStatus',
  );

  return auditRepository.insertSessionAuditLog(entry, client);
}

export async function listAuditLogs({ page, limit, ...filters }) {
  //pulls page, limit from the query parameters
  //and the rest are in filter array
  const offset = (page - 1) * limit; //how many rows to skip
  const { items, totalItems } = await auditRepository.findAuditLogs(filters, {
    limit,
    offset,
  });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getAuditLogById(logId) {
  const auditLog = await auditRepository.findAuditLogById(logId);
  if (!auditLog) {
    throw new AppError(404, 'Audit log not found');
  }

  return auditLog;
}
