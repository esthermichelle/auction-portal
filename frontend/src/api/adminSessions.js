import { apiRequest, buildQueryString, normalizePagination } from './client.js';
import { normalizeManagedSession } from './admin.js';

const SESSION_STATUSES = new Set([
  'SCHEDULED',
  'LIVE',
  'SUSPENDED',
]);

function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const normalized = normalizeManagedSession(raw);
  return {
    ...normalized,
    sessionStatus: normalized.status,
    listings: Array.isArray(raw.listings) ? raw.listings : [],
    returnReason: raw.returnReason ?? raw.return_reason ?? null,
    isMonitoring: Boolean(raw.isMonitoring ?? raw.is_monitoring ?? raw.monitoring),
    raw,
  };
}

function requireReason(reason, label) {
  if (typeof reason !== 'string' || !reason.trim()) {
    throw new Error(`${label} is required.`);
  }
  return reason.trim();
}

function normalizePage(response, page, limit) {
  const rows = Array.isArray(response?.data)
    ? response.data
    : Array.isArray(response?.items)
      ? response.items
      : [];
  return {
    data: rows.map(normalizeSession).filter(Boolean),
    pagination: normalizePagination(response?.pagination, page, limit, rows.length),
  };
}

export async function fetchAdminManagedSessions({ page = 1, limit = 20, status: _status, signal } = {}) {
  const response = await apiRequest(
    `/api/sessions/manage${buildQueryString({ page, limit })}`,
    { signal },
  );
  const result = normalizePage(response, page, limit);
  return result;
}

export async function fetchAdminManagedSessionById(sessionId, { signal } = {}) {
  const response = await apiRequest(`/api/sessions/manage/${encodeURIComponent(sessionId)}`, { signal });
  return normalizeSession(response?.session ?? response);
}

export async function approveAdminSession(sessionId) {
  return normalizeSession(await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/approve`, { method: 'POST' }));
}

export async function returnAdminSession(sessionId, reason) {
  return normalizeSession(await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/return`, {
    method: 'POST',
    body: { reason: requireReason(reason, 'Return reason') },
  }));
}

export async function joinSessionMonitor(sessionId) {
  return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/monitors`, { method: 'POST' });
}

export async function leaveSessionMonitor(sessionId) {
  return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/monitors`, { method: 'DELETE' });
}

export async function suspendAdminSession(sessionId, reason) {
  return normalizeSession(await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/suspend`, {
    method: 'POST',
    body: { reason: requireReason(reason, 'Suspension reason') },
  }));
}

export async function resumeAdminSession(sessionId, { newEndTime, reason } = {}) {
  const body = {};
  if (newEndTime !== undefined && newEndTime !== null && String(newEndTime).trim()) {
    if (!Number.isFinite(Date.parse(newEndTime))) throw new Error('Enter a valid new end date and time.');
    body.newEndTime = String(newEndTime).trim();
  }
  if (reason !== undefined && reason !== null && String(reason).trim()) body.reason = String(reason).trim();
  return normalizeSession(await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/resume`, {
    method: 'POST',
    ...(Object.keys(body).length ? { body } : {}),
  }));
}

export async function extendAdminSession(sessionId, { newEndTime, reason } = {}) {
  if (!newEndTime || !Number.isFinite(Date.parse(newEndTime))) throw new Error('A valid new end time is required.');
  const trimmedReason = requireReason(reason, 'Extension reason');
  return normalizeSession(await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/extend`, {
    method: 'PATCH',
    body: { newEndTime: String(newEndTime).trim(), reason: trimmedReason },
  }));
}

export async function cancelAdminSession(sessionId, reason) {
  return normalizeSession(await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/cancel`, {
    method: 'POST',
    body: { reason: requireReason(reason, 'Cancellation reason') },
  }));
}

export async function fetchAdminSessionParticipations(sessionId, { page = 1, limit = 20, refundStatus, signal } = {}) {
  const response = await apiRequest(
    `/api/sessions/${encodeURIComponent(sessionId)}/participations${buildQueryString({ page, limit, refundStatus })}`,
    { signal },
  );
  const rows = Array.isArray(response?.data) ? response.data : [];
  return {
    data: rows.map((row) => ({ ...row, payment: row.payment ?? null })),
    pagination: normalizePagination(response?.pagination, page, limit, rows.length),
  };
}

export async function refundSessionDeposit(sessionId, bidderId, reason = '') {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  return apiRequest(
    `/api/sessions/${encodeURIComponent(sessionId)}/participations/${encodeURIComponent(bidderId)}/refund`,
    {
      method: 'POST',
      ...(trimmedReason ? { body: { reason: trimmedReason } } : {}),
    },
  );
}

export async function fetchAdminPaymentReceipt(paymentId, { signal } = {}) {
  return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}`, { signal });
}

export async function fetchAdminListingReleasePass(listingId, { signal } = {}) {
  const response = await apiRequest(`/api/listings/${encodeURIComponent(listingId)}/release-pass`, { signal });
  return response?.releasePass ?? response;
}

export async function verifyAdminReleasePassCode(code, { signal } = {}) {
  const response = await apiRequest(`/api/release-passes/verify/${encodeURIComponent(code)}`, { signal });
  return response?.releasePass ?? response;
}

export function getAdminSessionControlState(session, nowMs = Date.now()) {
  const status = String(session?.sessionStatus ?? session?.status ?? '').toUpperCase();
  const endMs = session?.endTime ? Date.parse(session.endTime) : NaN;
  const endTimePassed = Number.isFinite(endMs) && endMs <= nowMs;
  return {
    canApprove: status === 'PENDING_APPROVAL',
    canReturn: status === 'PENDING_APPROVAL',
    canMonitor: SESSION_STATUSES.has(status),
    canSuspend: status === 'LIVE',
    canResume: status === 'SUSPENDED',
    resumeRequiresNewEndTime: status === 'SUSPENDED' && endTimePassed,
    canExtend: status === 'LIVE' || status === 'SUSPENDED',
    canCancel: SESSION_STATUSES.has(status),
  };
}

export function validateExtendEndTime(newEndTimeIso, currentEndTimeIso, nowMs = Date.now()) {
  const nextMs = Date.parse(newEndTimeIso);
  if (!Number.isFinite(nextMs)) return 'Enter a valid new end date and time.';
  if (nextMs <= nowMs) return 'New end time must be in the future.';
  const currentMs = Date.parse(currentEndTimeIso);
  if (Number.isFinite(currentMs) && nextMs <= currentMs) {
    return 'New end time must be later than the current end time.';
  }
  return '';
}
