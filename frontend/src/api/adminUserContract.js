// Wire field names validated by scripts/check-admin-contracts.mjs.
import { ADMIN_USER_CONTRACT } from './adminUserWireFields.js';

export function statusPayload({ accountStatus, reason }) {
  return { [ADMIN_USER_CONTRACT.statusField]: accountStatus, reason };
}

export function verificationPayload({ action, reason }) {
  if (!['APPROVE', 'REJECT'].includes(action))
    throw new Error('Invalid verification decision.');
  return {
    [ADMIN_USER_CONTRACT.verificationField]:
      action === 'APPROVE'
        ? ADMIN_USER_CONTRACT.approveValue
        : ADMIN_USER_CONTRACT.rejectValue,
    ...(reason ? { reason } : {}),
  };
}

export function staffPayload(payload) {
  if (
    ADMIN_USER_CONTRACT.emptyMiddleInitial === 'omit' &&
    payload.minit == null
  ) {
    const { minit, ...rest } = payload;
    return rest;
  }
  return payload;
}
