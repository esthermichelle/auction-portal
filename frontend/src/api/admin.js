import { apiRequest } from './client.js';

const ENDPOINTS = {
  sessions: '/api/sessions/manage',

  sessionById: (sessionId) =>
    `/api/sessions/manage/${encodeURIComponent(sessionId)}`,

  sessionAction: (sessionId, action) =>
    `/api/sessions/${encodeURIComponent(sessionId)}/${action}`,

  userById: (userId) =>
    `/api/users/${encodeURIComponent(userId)}`,
};

// ── Read operations ──

export async function fetchAdminSessions({
  page = 1,
  limit = 20,
  signal,
} = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  return apiRequest(`${ENDPOINTS.sessions}?${params}`, {
    signal,
  });
}

export async function fetchAdminSession(
  sessionId,
  { signal } = {},
) {
  return apiRequest(ENDPOINTS.sessionById(sessionId), {
    signal,
  });
}

export async function fetchAdminUser(
  userId,
  { signal } = {},
) {
  return apiRequest(ENDPOINTS.userById(userId), {
    signal,
  });
}

// ── Session approval ──

export async function approveSession(sessionId) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'approve'),
    { method: 'POST' },
  );
}

export async function returnSession(sessionId, reason) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'return'),
    {
      method: 'POST',
      body: { reason },
    },
  );
}

// ── Session monitoring ──

export async function joinSessionMonitoring(sessionId) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'monitors'),
    { method: 'POST' },
  );
}

export async function leaveSessionMonitoring(sessionId) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'monitors'),
    { method: 'DELETE' },
  );
}

// ── Live incident controls ──

export async function suspendSession(sessionId, reason) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'suspend'),
    {
      method: 'POST',
      body: { reason },
    },
  );
}

export async function resumeSession(
  sessionId,
  { newEndTime, reason } = {},
) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'resume'),
    {
      method: 'POST',
      body: { newEndTime, reason },
    },
  );
}

export async function extendSession(
  sessionId,
  { newEndTime, reason },
) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'extend'),
    {
      method: 'PATCH',
      body: { newEndTime, reason },
    },
  );
}

export async function cancelSession(sessionId, reason) {
  return apiRequest(
    ENDPOINTS.sessionAction(sessionId, 'cancel'),
    {
      method: 'POST',
      body: { reason },
    },
  );
}