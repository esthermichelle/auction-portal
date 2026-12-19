import { apiRequest } from './client.js';
export function isAdminMockMode() {
  return (
    Boolean(import.meta.env?.DEV) && import.meta.env.VITE_ADMIN_MOCK === 'true'
  );
}
export const ADMIN_DEMO_BANNER =
  'DEMO MODE — Admin settlement actions, escalations, defaults processing and user queue are simulated. No real records are modified.';
export class ApiNotImplementedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ApiNotImplementedError';
  }
}
const missing = (path) =>
  new ApiNotImplementedError(
    `${path} is not implemented by the current backend yet. Enable VITE_ADMIN_MOCK=true in development to test this screen with simulated data.`,
  );
async function mock() {
  if (!import.meta.env.DEV)
    throw new ApiNotImplementedError(
      'Mock mode is disabled in production builds.',
    );
  return (await import('./adminMock.js')).mockAdminApi;
}
export const ADMIN_SESSION_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'SCHEDULED',
  'LIVE',
  'SUSPENDED',
  'CLOSED',
  'CANCELLED',
];
export const ADMIN_SETTABLE_ACCOUNT_STATUSES = [
  'ACTIVE',
  'SUSPENDED',
  'BANNED',
];
export const AUDIT_LOG_TYPES = ['USER', 'SESSION'];
export const AUDIT_ACTOR_TYPES = ['ADMIN', 'SYSTEM'];
export const AUDIT_ACTION_TYPES = [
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
  'APPROVE_SESSION',
  'RETURN_SESSION_TO_DRAFT',
  'OPEN_SESSION',
  'SUSPEND_SESSION',
  'RESUME_SESSION',
  'EXTEND_SESSION',
  'CANCEL_SESSION',
  'CLOSE_SESSION',
];
const toNullableId = (value) => (value == null ? null : String(value));
const SESSION_ACTION_PATHS = {
  approveSession: 'approve',
  returnSession: 'return',
  suspendSession: 'suspend',
  resumeSession: 'resume',
  extendSession: 'extend',
  cancelSession: 'cancel',
  closeSession: 'close',
};
export function normalizeManagedSession(record) {
  if (!record || typeof record !== 'object') return null;
  const sessionId = toNullableId(
    record.sessionId ?? record.session_id ?? record.id,
  );
  return {
    sessionId,
    title: record.title ? String(record.title) : `Session #${sessionId}`,
    sellerId: toNullableId(record.sellerId ?? record.seller_id),
    sellerName:
      record.sellerName ??
      record.sellerEmail ??
      record.seller?.username ??
      null,
    sessionType: record.sessionType ?? record.session_type ?? null,
    status: String(
      record.sessionStatus ?? record.session_status ?? record.status ?? 'DRAFT',
    ).toUpperCase(),
    startTime: record.startTime ?? record.start_time ?? null,
    endTime: record.endTime ?? record.end_time ?? null,
    depositAmount:
      record.depositAmount != null || record.deposit_amount != null
        ? Number(record.depositAmount ?? record.deposit_amount)
        : null,
    listingCount: Number(
      record.listingCount ??
        record.listing_count ??
        record.listings?.length ??
        0,
    ),
    bidCount: Number(record.bidCount ?? record.bid_count ?? 0),
  };
}
export function normalizeAdminUser(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw.user ?? raw;
  const user =
    root.profile && typeof root.profile === 'object'
      ? { ...root, ...root.profile }
      : root;
  return {
    ...user,
    userId: toNullableId(user.userId ?? user.user_id ?? user.id),
    userRole: String(user.userRole ?? user.user_role ?? '').toUpperCase(),
    accountStatus: String(
      user.accountStatus ?? user.account_status ?? 'ACTIVE',
    ).toUpperCase(),
    verificationStatus:
      user.verificationStatus ?? user.verification_status ?? null,
    bidderType: user.bidderType ?? user.bidder_type ?? null,
    companyName: user.companyName ?? user.company_name ?? null,
    taxCardExpiryDate:
      user.taxCardExpiryDate ?? user.tax_card_expiry_date ?? null,
    createdAt: user.createdAt ?? user.created_at ?? null,
  };
}
export function normalizeAuditLog(record) {
  if (!record || typeof record !== 'object') return null;
  return {
    logId: toNullableId(record.logId ?? record.log_id ?? record.id),
    logType: String(record.logType ?? record.log_type ?? '').toUpperCase(),
    actorType: String(
      record.actorType ?? record.actor_type ?? '',
    ).toUpperCase(),
    actionType: String(
      record.actionType ?? record.action_type ?? '',
    ).toUpperCase(),
    adminId: toNullableId(record.adminId ?? record.admin_id),
    targetUserId: toNullableId(record.targetUserId ?? record.target_user_id),
    sessionId: toNullableId(record.sessionId ?? record.session_id),
    previousStatus:
      record.previousStatus ??
      record.previousAccountStatus ??
      record.previousSessionStatus ??
      record.previous_account_status ??
      record.previous_session_status ??
      null,
    newStatus:
      record.newStatus ??
      record.newAccountStatus ??
      record.newSessionStatus ??
      record.new_account_status ??
      record.new_session_status ??
      null,
    reason: record.reason ?? null,
    createdAt:
      record.createdAt ?? record.created_at ?? record.timestamp ?? null,
    raw: record,
  };
}
const query = (options) => {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(options || {}))
    if (value != null && String(value).trim())
      searchParams.set(key, String(value).trim());
  const serialized = searchParams.toString();
  return serialized ? `?${serialized}` : '';
};
export async function fetchManagedSessions({
  page = 1,
  limit = 50,
  signal,
} = {}) {
  if (isAdminMockMode())
    return (await mock()).fetchManagedSessions({ page, limit });
  const response = await apiRequest(
    `/api/sessions/manage${query({ page, limit })}`,
    {
      signal,
    },
  );
  return {
    data: (response?.data ?? response?.items ?? response ?? [])
      .map(normalizeManagedSession)
      .filter(Boolean),
    pagination: response?.pagination ?? null,
  };
}
async function sessionAction(name, idValue, payload, method = 'POST') {
  if (isAdminMockMode())
    return (await mock())[name](
      idValue,
      ...(payload === undefined ? [] : [payload]),
    );
  const response = await apiRequest(
    `/api/sessions/${encodeURIComponent(idValue)}/${SESSION_ACTION_PATHS[name] ?? 'close'}`,
    { method, ...(payload === undefined ? {} : { body: payload }) },
  );
  return normalizeManagedSession(response?.session ?? response);
}
export const closeSession = (sessionId, reason = '') =>
  isAdminMockMode()
    ? mock().then((mockApi) => mockApi.closeSession(sessionId, reason))
    : Promise.reject(missing('POST /api/sessions/:id/close'));
export const approveSession = (sessionId) =>
  sessionAction('approveSession', sessionId);
export const returnSession = (sessionId, reason) =>
  isAdminMockMode()
    ? mock().then((api) => api.returnSession(sessionId, reason))
    : sessionAction('returnSession', sessionId, { reason });
export const suspendSession = (sessionId, reason) =>
  isAdminMockMode()
    ? mock().then((api) => api.suspendSession(sessionId, reason))
    : sessionAction('suspendSession', sessionId, { reason });
export async function resumeSession(sessionId, { reason, newEndTime } = {}) {
  if (isAdminMockMode())
    return (await mock()).resumeSession(sessionId, { reason, newEndTime });
  const body = {};
  if (reason?.trim()) body.reason = reason.trim();
  if (newEndTime?.trim()) body.newEndTime = newEndTime.trim();
  return sessionAction('resumeSession', sessionId, body);
}
export const extendSession = (sessionId, payload) =>
  sessionAction('extendSession', sessionId, payload, 'PATCH');
export const cancelSession = (sessionId, reason) =>
  isAdminMockMode()
    ? mock().then((api) => api.cancelSession(sessionId, reason))
    : sessionAction('cancelSession', sessionId, { reason });
async function fetchAllAdminRows(path) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const result = await apiRequest(`${path}${separator}page=${page}&limit=100`);
    rows.push(...(result?.data ?? result?.items ?? []));
    if (!result?.pagination?.hasNextPage) return rows;
  }
}

async function fetchListingsForAdmin(status) {
  const sessions = await fetchAllAdminRows('/api/sessions/manage');
  return sessions.flatMap((session) =>
    (session.listings ?? []).filter((listing) => listing.listingStatus === status)
      .map((listing) => ({
        ...listing,
        listingId: String(listing.listingId),
        sessionId: String(session.sessionId),
        sessionTitle: `Session #${session.sessionId}`,
        lotTitle: `Lot #${listing.lotId} (${listing.lotType})`,
        sellerName: `Seller #${session.sellerId}`,
        winnerLabel: listing.winnerBidderId ? `Bidder #${listing.winnerBidderId}` : '—',
        approvalStatus: listing.approvalStatus,
        escalatedAt: listing.winDate,
      })),
  );
}

export async function fetchSessionDeposits(sessionId) {
  return fetchAllAdminRows(`/api/sessions/${encodeURIComponent(sessionId)}/participations`);
}

export async function refundSessionDeposit(sessionId, bidderId, reason) {
  return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/participations/${encodeURIComponent(bidderId)}/refund`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });
}

export async function fetchEscalatedApprovals() {
  if (isAdminMockMode()) return (await mock()).fetchEscalatedApprovals();
  return fetchListingsForAdmin('PENDING_APPROVAL');
}
export async function adminApproveWin(listingId, reason = '') {
  if (isAdminMockMode())
    return (await mock()).adminApproveWin(listingId, reason);
  throw missing(
    'POST /api/listings/:listingId/approve-winner (ADMIN override)',
  );
}
export async function adminRejectWin(listingId, reason = '') {
  if (isAdminMockMode())
    return (await mock()).adminRejectWin(listingId, reason);
  throw missing('POST /api/listings/:listingId/reject-winner (ADMIN override)');
}
export async function previewOverdueDefaults() {
  if (isAdminMockMode()) return (await mock()).previewOverdueDefaults();
  return fetchListingsForAdmin('DEFAULTED');
}
export async function processOverdueDefaults() {
  if (isAdminMockMode()) return (await mock()).processOverdueDefaults();
  throw missing('POST /api/payments/process-defaults');
}
export async function fetchAdminUsers(filters = {}, opts = {}) {
  if (isAdminMockMode()) return (await mock()).fetchAdminUsers(filters);
  try {
    const response = await apiRequest(
      `/api/users${query({ page: 1, limit: 50, ...filters })}`,
      { signal: opts.signal },
    );
    return (response?.data ?? response?.items ?? response ?? [])
      .map(normalizeAdminUser)
      .filter(Boolean);
  } catch (error) {
    if (error?.status === 404) throw missing('GET /api/users');
    throw error;
  }
}
export async function fetchUserById(userId, { signal } = {}) {
  if (isAdminMockMode()) return (await mock()).fetchUserById(userId);
  return normalizeAdminUser(
    await apiRequest(`/api/users/${encodeURIComponent(userId)}`, { signal }),
  );
}
export async function updateBidderVerification(
  userId,
  { verificationStatus, reason },
) {
  if (isAdminMockMode())
    return (await mock()).updateBidderVerification(userId, {
      verificationStatus,
      reason,
    });
  const body = { verificationStatus };
  if (reason?.trim()) body.reason = reason.trim();
  return normalizeAdminUser(
    await apiRequest(`/api/users/${encodeURIComponent(userId)}/verification`, {
      method: 'PATCH',
      body,
    }),
  );
}
export async function updateUserAccountStatus(
  userId,
  { accountStatus, reason },
) {
  if (isAdminMockMode())
    return (await mock()).updateUserAccountStatus(userId, {
      accountStatus,
      reason,
    });
  return normalizeAdminUser(
    await apiRequest(`/api/users/${encodeURIComponent(userId)}/status`, {
      method: 'PATCH',
      body: { accountStatus, reason: reason.trim() },
    }),
  );
}
export async function fetchAuditLogs(filters = {}, opts = {}) {
  if (isAdminMockMode()) return (await mock()).fetchAuditLogs(filters);
  const response = await apiRequest(`/api/audit-logs${query(filters)}`, {
    signal: opts.signal,
  });
  return {
    data: (response?.data ?? []).map(normalizeAuditLog).filter(Boolean),
    pagination: response?.pagination ?? null,
  };
}
export async function fetchAuditLogById(logId, { signal } = {}) {
  if (isAdminMockMode()) return (await mock()).fetchAuditLogById(logId);
  const response = await apiRequest(
    `/api/audit-logs/${encodeURIComponent(logId)}`,
    {
      signal,
    },
  );
  return normalizeAuditLog(response?.auditLog ?? response);
}
export async function createSellerAccount(payload) {
  if (isAdminMockMode()) {
    throw new Error("Seller creation requires live API mode.");
  }

  return apiRequest("/api/users/sellers", {
    method: "POST",
    body: payload,
  });
}