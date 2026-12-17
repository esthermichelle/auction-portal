import { apiRequest } from "./client.js";
export function isAdminMockMode() {
  return (
    Boolean(import.meta.env?.DEV) && import.meta.env.VITE_ADMIN_MOCK === "true"
  );
}
export const ADMIN_DEMO_BANNER =
  "DEMO MODE — Admin settlement actions, escalations, defaults processing and user queue are simulated. No real records are modified.";
export class ApiNotImplementedError extends Error {
  constructor(message) {
    super(message);
    this.name = "ApiNotImplementedError";
  }
}
const missing = (path) =>
  new ApiNotImplementedError(
    `${path} is not implemented by the current backend yet. Enable VITE_ADMIN_MOCK=true in development to test this screen with simulated data.`,
  );
async function mock() {
  if (!import.meta.env.DEV)
    throw new ApiNotImplementedError(
      "Mock mode is disabled in production builds.",
    );
  return (await import("./adminMock.js")).mockAdminApi;
}
export const ADMIN_SESSION_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "SCHEDULED",
  "LIVE",
  "SUSPENDED",
  "CLOSED",
  "CANCELLED",
];
export const ADMIN_SETTABLE_ACCOUNT_STATUSES = [
  "ACTIVE",
  "SUSPENDED",
  "BANNED",
];
export const AUDIT_LOG_TYPES = ["USER", "SESSION"];
export const AUDIT_ACTOR_TYPES = ["ADMIN", "SYSTEM"];
export const AUDIT_ACTION_TYPES = [
  "BOOTSTRAP_ADMIN",
  "CREATE_ADMIN",
  "CREATE_SELLER",
  "SUSPEND_USER",
  "REACTIVATE_USER",
  "BAN_USER",
  "RESTORE_BANNED_USER",
  "RESTORE_DEFAULTED_USER",
  "AUTO_DEFAULT_BIDDER",
  "APPROVE_BIDDER_VERIFICATION",
  "REJECT_BIDDER_VERIFICATION",
  "EXPIRE_DEALER_TAX_CARD",
  "REFUND_DEPOSIT",
  "APPROVE_SESSION",
  "RETURN_SESSION_TO_DRAFT",
  "OPEN_SESSION",
  "SUSPEND_SESSION",
  "RESUME_SESSION",
  "EXTEND_SESSION",
  "CANCEL_SESSION",
  "CLOSE_SESSION",
];
const id = (v) => (v == null ? null : String(v));
export function normalizeManagedSession(r) {
  if (!r || typeof r !== "object") return null;
  const sessionId = id(r.sessionId ?? r.session_id ?? r.id);
  return {
    sessionId,
    title: r.title ? String(r.title) : `Session #${sessionId}`,
    sellerId: id(r.sellerId ?? r.seller_id),
    sellerName: r.sellerName ?? r.sellerEmail ?? r.seller?.username ?? null,
    sessionType: r.sessionType ?? r.session_type ?? null,
    status: String(
      r.sessionStatus ?? r.session_status ?? r.status ?? "DRAFT",
    ).toUpperCase(),
    startTime: r.startTime ?? r.start_time ?? null,
    endTime: r.endTime ?? r.end_time ?? null,
    depositAmount:
      r.depositAmount != null || r.deposit_amount != null
        ? Number(r.depositAmount ?? r.deposit_amount)
        : null,
    listingCount: Number(
      r.listingCount ?? r.listing_count ?? r.listings?.length ?? 0,
    ),
    bidCount: Number(r.bidCount ?? r.bid_count ?? 0),
  };
}
export function normalizeAdminUser(raw) {
  if (!raw || typeof raw !== "object") return null;
  const root = raw.user ?? raw;
  const u =
    root.profile && typeof root.profile === "object"
      ? { ...root, ...root.profile }
      : root;
  return {
    ...u,
    userId: id(u.userId ?? u.user_id ?? u.id),
    userRole: String(u.userRole ?? u.user_role ?? "").toUpperCase(),
    accountStatus: String(
      u.accountStatus ?? u.account_status ?? "ACTIVE",
    ).toUpperCase(),
    verificationStatus: u.verificationStatus ?? u.verification_status ?? null,
    bidderType: u.bidderType ?? u.bidder_type ?? null,
    companyName: u.companyName ?? u.company_name ?? null,
    taxCardExpiryDate: u.taxCardExpiryDate ?? u.tax_card_expiry_date ?? null,
    createdAt: u.createdAt ?? u.created_at ?? null,
  };
}
export function normalizeAuditLog(r) {
  if (!r || typeof r !== "object") return null;
  return {
    logId: id(r.logId ?? r.log_id ?? r.id),
    logType: String(r.logType ?? r.log_type ?? "").toUpperCase(),
    actorType: String(r.actorType ?? r.actor_type ?? "").toUpperCase(),
    actionType: String(r.actionType ?? r.action_type ?? "").toUpperCase(),
    adminId: id(r.adminId ?? r.admin_id),
    targetUserId: id(r.targetUserId ?? r.target_user_id),
    sessionId: id(r.sessionId ?? r.session_id),
    previousStatus:
      r.previousStatus ??
      r.previousAccountStatus ??
      r.previousSessionStatus ??
      r.previous_account_status ??
      r.previous_session_status ??
      null,
    newStatus:
      r.newStatus ??
      r.newAccountStatus ??
      r.newSessionStatus ??
      r.new_account_status ??
      r.new_session_status ??
      null,
    reason: r.reason ?? null,
    createdAt: r.createdAt ?? r.created_at ?? r.timestamp ?? null,
    raw: r,
  };
}
const query = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o || {}))
    if (v != null && String(v).trim()) p.set(k, String(v).trim());
  const s = p.toString();
  return s ? `?${s}` : "";
};
export async function fetchManagedSessions({
  page = 1,
  limit = 50,
  signal,
} = {}) {
  if (isAdminMockMode())
    return (await mock()).fetchManagedSessions({ page, limit });
  const b = await apiRequest(`/api/sessions/manage${query({ page, limit })}`, {
    signal,
  });
  return {
    data: (b?.data ?? b?.items ?? b ?? [])
      .map(normalizeManagedSession)
      .filter(Boolean),
    pagination: b?.pagination ?? null,
  };
}
async function sessionAction(name, idValue, payload, method = "POST") {
  if (isAdminMockMode())
    return (await mock())[name](
      idValue,
      ...(payload === undefined ? [] : [payload]),
    );
  const b = await apiRequest(
    `/api/sessions/${encodeURIComponent(idValue)}/${name === "approveSession" ? "approve" : name === "returnSession" ? "return" : name === "suspendSession" ? "suspend" : name === "resumeSession" ? "resume" : name === "extendSession" ? "extend" : name === "cancelSession" ? "cancel" : "close"}`,
    { method, ...(payload === undefined ? {} : { body: payload }) },
  );
  return normalizeManagedSession(b?.session ?? b);
}
export const closeSession = (i, r = "") =>
  isAdminMockMode()
    ? mock().then((m) => m.closeSession(i, r))
    : Promise.reject(missing("POST /api/sessions/:id/close"));
export const approveSession = (i) => sessionAction("approveSession", i);
export const returnSession = (i, reason) =>
  isAdminMockMode()
    ? mock().then((api) => api.returnSession(i, reason))
    : sessionAction("returnSession", i, { reason });
export const suspendSession = (i, reason) =>
  isAdminMockMode()
    ? mock().then((api) => api.suspendSession(i, reason))
    : sessionAction("suspendSession", i, { reason });
export async function resumeSession(i, { reason, newEndTime } = {}) {
  if (isAdminMockMode())
    return (await mock()).resumeSession(i, { reason, newEndTime });
  const body = {};
  if (reason?.trim()) body.reason = reason.trim();
  if (newEndTime?.trim()) body.newEndTime = newEndTime.trim();
  return sessionAction("resumeSession", i, body);
}
export const extendSession = (i, p) =>
  sessionAction("extendSession", i, p, "PATCH");
export const cancelSession = (i, reason) =>
  isAdminMockMode()
    ? mock().then((api) => api.cancelSession(i, reason))
    : sessionAction("cancelSession", i, { reason });
export async function fetchEscalatedApprovals() {
  if (isAdminMockMode()) return (await mock()).fetchEscalatedApprovals();
  throw missing("GET /api/admin/escalated-approvals");
}
export async function adminApproveWin(i, r = "") {
  if (isAdminMockMode()) return (await mock()).adminApproveWin(i, r);
  throw missing(
    "POST /api/listings/:listingId/approve-winner (ADMIN override)",
  );
}
export async function adminRejectWin(i, r = "") {
  if (isAdminMockMode()) return (await mock()).adminRejectWin(i, r);
  throw missing("POST /api/listings/:listingId/reject-winner (ADMIN override)");
}
export async function previewOverdueDefaults() {
  if (isAdminMockMode()) return (await mock()).previewOverdueDefaults();
  throw missing("GET /api/payments/overdue-defaults/preview");
}
export async function processOverdueDefaults() {
  if (isAdminMockMode()) return (await mock()).processOverdueDefaults();
  throw missing("POST /api/payments/process-defaults");
}
export async function fetchAdminUsers(filters = {}, opts = {}) {
  if (isAdminMockMode()) return (await mock()).fetchAdminUsers(filters);
  try {
    const b = await apiRequest(
      `/api/users${query({ page: 1, limit: 50, ...filters })}`,
      { signal: opts.signal },
    );
    return (b?.data ?? b?.items ?? b ?? [])
      .map(normalizeAdminUser)
      .filter(Boolean);
  } catch (error) {
    if (error?.status === 404) throw missing("GET /api/users");
    throw error;
  }
}
export async function fetchUserById(i, { signal } = {}) {
  if (isAdminMockMode()) return (await mock()).fetchUserById(i);
  return normalizeAdminUser(
    await apiRequest(`/api/users/${encodeURIComponent(i)}`, { signal }),
  );
}
export async function updateBidderVerification(
  i,
  { verificationStatus, reason },
) {
  if (isAdminMockMode())
    return (await mock()).updateBidderVerification(i, {
      verificationStatus,
      reason,
    });
  const body = { verificationStatus };
  if (reason?.trim()) body.reason = reason.trim();
  return normalizeAdminUser(
    await apiRequest(`/api/users/${encodeURIComponent(i)}/verification`, {
      method: "PATCH",
      body,
    }),
  );
}
export async function updateUserAccountStatus(i, { accountStatus, reason }) {
  if (isAdminMockMode())
    return (await mock()).updateUserAccountStatus(i, { accountStatus, reason });
  return normalizeAdminUser(
    await apiRequest(`/api/users/${encodeURIComponent(i)}/status`, {
      method: "PATCH",
      body: { accountStatus, reason: reason.trim() },
    }),
  );
}
export async function fetchAuditLogs(filters = {}, opts = {}) {
  if (isAdminMockMode()) return (await mock()).fetchAuditLogs(filters);
  const b = await apiRequest(`/api/audit-logs${query(filters)}`, {
    signal: opts.signal,
  });
  return {
    data: (b?.data ?? []).map(normalizeAuditLog).filter(Boolean),
    pagination: b?.pagination ?? null,
  };
}
export async function fetchAuditLogById(i, { signal } = {}) {
  if (isAdminMockMode()) return (await mock()).fetchAuditLogById(i);
  const b = await apiRequest(`/api/audit-logs/${encodeURIComponent(i)}`, {
    signal,
  });
  return normalizeAuditLog(b?.auditLog ?? b);
}
