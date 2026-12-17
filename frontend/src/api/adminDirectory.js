import { apiRequest } from './client.js';
import {
  staffPayload,
  statusPayload,
  verificationPayload,
} from './adminUserContract.js';

const userPath = (id) => `/api/users/${encodeURIComponent(id)}`;
export function fetchAdminUsers({
  page = 1,
  limit = 20,
  userRole,
  accountStatus,
  verificationStatus,
  bidderType,
  search,
  signal,
} = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  for (const [key, value] of Object.entries({
    userRole,
    accountStatus,
    verificationStatus,
    bidderType,
    search: search?.trim(),
  })) {
    if (value) params.set(key, value);
  }
  return apiRequest(`/api/users?${params}`, { signal });
}

export function fetchUserDetails(userId, { signal } = {}) {
  return apiRequest(userPath(userId), { signal });
}

export function createStaffUser(role, payload) {
  if (!['ADMIN', 'SELLER'].includes(role))
    throw new Error('Invalid staff role.');
  return apiRequest(`/api/users/${role === 'ADMIN' ? 'admins' : 'sellers'}`, {
    method: 'POST',
    body: staffPayload(payload),
  });
}

export function updateAdminUserStatus(userId, body) {
  return apiRequest(`${userPath(userId)}/status`, {
    method: 'PATCH',
    body: statusPayload(body),
  });
}

export function updateAdminVerification(userId, body) {
  return apiRequest(`${userPath(userId)}/verification`, {
    method: 'PATCH',
    body: verificationPayload(body),
  });
}
