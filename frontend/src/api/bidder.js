import { apiRequest, buildQueryString, normalizePagination } from './client.js';

// ---------------------------------------------------------------------------
// Mock mode detection.
//
// Mock mode is development-only: it requires DEV mode and the explicit
// VITE_BIDDER_MOCK=true opt-in. It is never enabled in production builds.
// ---------------------------------------------------------------------------

export function isMockMode() {
  return Boolean(import.meta.env?.DEV) && import.meta.env.VITE_BIDDER_MOCK === 'true';
}

// Development-only mock eligibility override. It only affects the local
// eligibility evaluation; it never modifies AuthContext or the real user
// and is never sent to the real backend.
export function isMockVerificationOverride() {
  return isMockMode() && import.meta.env.VITE_BIDDER_MOCK_VERIFICATION === 'VERIFIED';
}

// Returns a (possibly overridden) user for eligibility evaluation only.
// The authenticated user stored in AuthContext is never mutated.
export function resolveEligibilityUser(user) {
  if (!user || !isMockVerificationOverride()) return user;
  return { ...user, verificationStatus: 'VERIFIED', mockVerificationOverride: true };
}

// Persistent demo-mode banner text shown whenever mock mode is active.
export const DEMO_MODE_BANNER =
  'DEMO MODE — Auctions, bids, payments and release passes are simulated. No real transactions are made.';

// ---------------------------------------------------------------------------
// Error type for endpoints the real backend has not implemented yet.
// ---------------------------------------------------------------------------

export class ApiNotImplementedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ApiNotImplementedError';
  }
}

// ---------------------------------------------------------------------------
// Session status mapping.
//
// Real backend session statuses (backend/src/config/constants.js):
//   DRAFT, PENDING_APPROVAL, SCHEDULED, LIVE, SUSPENDED, CLOSED, CANCELLED
// Presentation statuses used by the bidder UI:
//   SCHEDULED -> UPCOMING, LIVE -> OPEN, CLOSED/CANCELLED/SUSPENDED -> CLOSED
// ---------------------------------------------------------------------------

export function sessionDisplayStatus(status) {
  const value = String(status || '').toUpperCase();
  // Presentation mappings: LIVE -> OPEN, SCHEDULED -> UPCOMING.
  if (value === 'LIVE') return 'OPEN';
  if (value === 'SCHEDULED') return 'UPCOMING';
  if (value === 'OPEN' || value === 'UPCOMING') return value;
  if (value === 'CLOSED' || value === 'CANCELLED' || value === 'SUSPENDED') {
    return 'CLOSED';
  }
  // DRAFT, PENDING_APPROVAL and unknown statuses display as UPCOMING but
  // remain non-joinable (eligibility uses the raw status, fail-closed).
  return 'UPCOMING';
}

export function sessionAcceptsRegistrations(status) {
  const value = String(status || '').toUpperCase();
  return value === 'SCHEDULED';
}

export function isDealerTaxCardExpired(user, nowMs = Date.now()) {
  if (user?.bidderType !== 'DEALER' || !user?.taxCardExpiryDate) return false;
  const expiryMs = Date.parse(user.taxCardExpiryDate);
  return Number.isFinite(expiryMs) && expiryMs < nowMs;
}

export function getRegistrationEligibility(session, user, participation, nowMs = Date.now()) {
  if (!user || user.userRole !== 'BIDDER') return { allowed: false, reason: 'Bidder account required.' };
  if (user.accountStatus === 'DEFAULTED') return { allowed: false, reason: 'Defaulted accounts are read-only.' };
  if (user.accountStatus !== 'ACTIVE') return { allowed: false, reason: 'Account must be ACTIVE to register.' };
  if (user.verificationStatus !== 'VERIFIED') return { allowed: false, reason: 'Account verification must be VERIFIED.' };
  if (isDealerTaxCardExpired(user, nowMs)) return { allowed: false, reason: 'Dealer tax card has expired. Resubmit verification in Account.' };
  if (participation) return { allowed: false, reason: 'Already registered for this session.' };
  const status = String(session?.statusRaw ?? session?.sessionStatus ?? session?.status ?? '').toUpperCase();
  const startMs = session?.startTime ? Date.parse(session.startTime) : NaN;
  const endMs = session?.endTime ? Date.parse(session.endTime) : NaN;
  if (status !== 'SCHEDULED') return { allowed: false, reason: 'Registration is open only while the session is SCHEDULED.' };
  if (Number.isFinite(startMs) && nowMs >= startMs) return { allowed: false, reason: 'Registration closed once the session start time passed.' };
  if (Number.isFinite(endMs) && nowMs >= endMs) return { allowed: false, reason: 'This session has already ended.' };
  return { allowed: true, reason: '' };
}

export function canSettleInstallment(user, installment) {
  if (user?.accountStatus !== 'ACTIVE') return false;
  return ['PENDING', 'UNPAID', 'DUE'].includes(String(installment?.paymentStatus ?? '').toUpperCase());
}

export function parseTaxCardExpiryUtc(raw) {
  if (!raw || typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    const valid =
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day;
    return valid ? parsed : null;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// ---------------------------------------------------------------------------
// Eligibility evaluation.
//
// The bidder verification enum is PENDING / VERIFIED / REJECTED / EXPIRED.
// accountStatus must be ACTIVE (DEFAULTED accounts stay authenticated but
// cannot perform restricted operations).
// ---------------------------------------------------------------------------

export function evaluateBidderEligibility(user, session) {
  const checks = [];

  if (!user) {
    return {
      eligible: false,
      checks: [
        {
          key: 'auth',
          passed: false,
          reason: 'You must be signed in as a bidder.',
        },
      ],
    };
  }

  const isBidder =
    String(user.userRole || '').toUpperCase() === 'BIDDER';

  checks.push({
    key: 'role',
    passed: isBidder,
    reason: isBidder
      ? 'Authenticated bidder account.'
      : 'Only BIDDER accounts can participate.',
  });

  const status = String(user.accountStatus || '').toUpperCase();
  const statusOk = status === 'ACTIVE';
  checks.push({
    key: 'accountStatus',
    passed: statusOk,
    reason: statusOk
      ? 'Account status is ACTIVE.'
      : status === 'DEFAULTED'
        ? 'Account is DEFAULTED (read-only). Resolve outstanding settlements before bidding.'
        : `Account status is ${status || 'UNKNOWN'} and cannot participate.`,
  });

  const verification =
    String(user.verificationStatus || 'PENDING').toUpperCase();
  const verified = verification === 'VERIFIED';
  checks.push({
    key: 'verification',
    passed: verified,
    reason: verified
      ? 'Identity verification approved.'
      : `Verification status is ${verification}. Approval is required before placing bids.`,
  });

  if (String(user.bidderType || '').toUpperCase() === 'DEALER') {
    const expiryRaw = user.taxCardExpiryDate;
    const expiryDate = parseTaxCardExpiryUtc(expiryRaw);
    const taxValid = Boolean(
      expiryDate && expiryDate.getTime() > Date.now(),
    );
    checks.push({
      key: 'taxCard',
      passed: taxValid,
      reason: taxValid
        ? `Dealer tax card valid through ${expiryRaw}.`
        : expiryDate
          ? `Dealer tax card expired on ${expiryRaw}.`
          : 'Dealer tax card expiry date is missing or invalid.',
    });
  }

  if (session?.allowedBidderTypes?.length) {
    const allowed = session.allowedBidderTypes.includes(
      String(user.bidderType || '').toUpperCase(),
    );
    checks.push({
      key: 'bidderType',
      passed: allowed,
      reason: allowed
        ? `Open to ${user.bidderType} bidders.`
        : `This session is restricted to ${session.allowedBidderTypes.join(', ')} bidders.`,
    });
  }

  return {
    eligible: checks.every((check) => check.passed),
    checks,
  };
}

// ---------------------------------------------------------------------------
// Normalization helpers.
//
// The frontend model keeps both listingId and itemId for auction listings
// (the bid table references listing_id, not item_id).
// ---------------------------------------------------------------------------

function toNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toId(value) {
  if (value === null || value === undefined) return null;
  return String(value);
}

function resolveAllowedBidderTypes(raw) {
  if (Array.isArray(raw?.allowedBidderTypes)) {
    return raw.allowedBidderTypes.map((t) => String(t).toUpperCase());
  }
  const sessionType = String(
    raw?.sessionType ?? raw?.session_type ?? '',
  ).toUpperCase();
  if (sessionType === 'BULK_AND_SCRAP') {
    return ['DEALER'];
  }
  return null;
}

function normalizeListing(listing, index) {
  const listingId = toId(listing?.listingId ?? listing?.listing_id);
  const lotId = toId(listing?.lotId ?? listing?.lot_id);
  const itemId = toId(listing?.itemId ?? listing?.item_id ?? lotId ?? listingId);
  return {
    listingId,
    lotId,
    itemId,
    status: String(listing?.listingStatus ?? listing?.status ?? '').toUpperCase(),
    lotNumber: listing?.lotNumber ? String(listing.lotNumber) : `Lot #${lotId ?? index + 1}`,
    title: listing?.title ? String(listing.title) : `Listing ${listingId}`,
    category: listing?.category ? String(listing.category) : listing?.lotType ? String(listing.lotType) : 'General',
    condition: listing?.condition ? String(listing.condition) : listing?.listingStatus ? String(listing.listingStatus) : '—',
    startingPrice: toNumber(listing?.startingPrice ?? listing?.starting_price),
    minBidIncrement: toNumber(listing?.minBidIncrement ?? listing?.min_bid_increment, 0),
    highestBid: toNumber(listing?.highestBid ?? listing?.highest_bid ?? 0),
    highestBidderLabel: listing?.highestBidderLabel ?? null,
    bidCount: toNumber(listing?.bidCount, 0),
    isUserHighest: Boolean(listing?.isUserHighest),
  };
}

// Normalizes a raw backend session (or a mock session) into the UI model.
// Mock sessions are already in UI shape and pass through with light
// normalization; live sessions are mapped from the repository columns.
export function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const status = raw.status !== undefined ? raw.status : raw.sessionStatus;
  const endsAt = raw.endsAt ?? raw.endTime ?? null;
  const depositRequired =
    raw.depositRequired !== undefined ? raw.depositRequired : raw.depositAmount ?? null;
  const sessionType = raw.sessionType ?? raw.session_type ?? null;
  const items = Array.isArray(raw.items)
    ? raw.items.map(normalizeListing)
    : Array.isArray(raw.listings)
      ? raw.listings.map(normalizeListing)
      : [];

  return {
    sessionId: toId(raw.sessionId ?? raw.session_id),
    title: raw.title ? String(raw.title) : `Auction session ${toId(raw.sessionId ?? raw.session_id)}`,
    authority: raw.authority ? String(raw.authority) : '—',
    location: raw.location ? String(raw.location) : '—',
    sessionType: sessionType ? String(sessionType).toUpperCase() : null,
    status: sessionDisplayStatus(status),
    statusRaw: status ? String(status) : null,
    startTime: raw.startTime ?? raw.start_time ?? null,
    endTime: raw.endTime ?? raw.end_time ?? null,
    endsAt,
    depositRequired: depositRequired === null || depositRequired === undefined ? null : toNumber(depositRequired),
    allowedBidderTypes: resolveAllowedBidderTypes(raw),
    registered: Boolean(raw.registered),
    depositStatus: raw.depositStatus ? String(raw.depositStatus) : null,
    items,
  };
}

export function sessionsMatchFilters(sessions, filters = {}) {
  const search = typeof filters.search === 'string' ? filters.search.trim().toLowerCase() : '';
  const statusFilter = filters.status && filters.status !== 'ALL' ? String(filters.status).toUpperCase() : null;
  return sessions.filter((session) => {
    if (statusFilter && session.status !== statusFilter) return false;
    if (!search) return true;
    const haystack = [
      session.title,
      ...(session.items ?? []).flatMap(item => [item.title, item.lotNumber]),
      session.authority,
      session.location,
      session.sessionId,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(search);
  });
}

// Minimum valid next bid for a listing, based on starting price and the
// minimum bid increment. Never relies on HTML attributes.
export function minimumNextBid(listing) {
  const startingPrice = toNumber(
    listing?.startingPrice ?? listing?.starting_price,
    0,
  );
  const increment = toNumber(
    listing?.minBidIncrement ?? listing?.min_bid_increment,
    0,
  );
  const current = toNumber(
    listing?.highestBid ?? listing?.highest_bid,
    0,
  );
  if (current <= 0) {
    return startingPrice;
  }
  const step = increment > 0 ? increment : 1;
  return Math.max(startingPrice, current + step);
}

function hasAtMostTwoDecimals(value) {
  return Math.abs(value * 100 - Math.round(value * 100)) <= 1e-6;
}

export function validateBidAmount(listing, amount) {
  const minNext = minimumNextBid(listing);
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return { valid: false, error: 'Enter a numeric bid amount.' };
  }
  if (amount <= 0) {
    return { valid: false, error: 'Bid amount must be greater than zero.' };
  }
  if (!hasAtMostTwoDecimals(amount)) {
    return {
      valid: false,
      error: 'Bid amount can have at most two decimal places.',
    };
  }
  if (amount < minNext) {
    return {
      valid: false,
      error: `Bid amount must be at least ${minNext.toLocaleString('en-US')}.`,
    };
  }
  return { valid: true, minNext };
}

export function isSelfOutbidConfirmationError(err) {
  if (!err || typeof err !== 'object') return false;
  return (
    err.details?.code === 'SELF_OUTBID_CONFIRMATION_REQUIRED' ||
    err.data?.details?.code === 'SELF_OUTBID_CONFIRMATION_REQUIRED' ||
    err.body?.details?.code === 'SELF_OUTBID_CONFIRMATION_REQUIRED' ||
    err.code === 'SELF_OUTBID_CONFIRMATION_REQUIRED'
  );
}

// ---------------------------------------------------------------------------
// API adapter.
// ---------------------------------------------------------------------------

async function loadMockApi() {
  // The mock adapter is development-only. In production builds
  // import.meta.env.DEV is statically replaced with `false`, so this branch —
  // and the dynamic import of bidderMock.js with it — is removed by the
  // bundler and no mock code ships in the production bundle.
  if (!import.meta.env.DEV) {
    throw new ApiNotImplementedError(
      'Mock mode is disabled in production builds.',
    );
  }
  const mod = await import('./bidderMock.js');
  return mod.mockBidderApi;
}

// Normalizes one row from GET /api/users/me/participations, whose real
// shape is { registration: { bidderId, sessionId, registerDate, refundStatus },
// payment, session: { sessionId, ... } } inside { items, pagination }.
export function normalizeParticipation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const registration = raw.registration ?? raw;
  const sessionId = toId(
    registration.sessionId ??
      registration.session_id ??
      raw.sessionId ??
      raw.session_id ??
      raw.session?.sessionId ??
      raw.session?.session_id,
  );
  if (!sessionId) return null;
  const refundStatus =
    registration.refundStatus ?? registration.refund_status ?? raw.refundStatus ?? null;
  return {
    ...raw,
    sessionId,
    status: 'REGISTERED',
    userId: registration.bidderId ?? registration.userId ?? raw.userId ?? null,
    refundStatus: refundStatus ? String(refundStatus) : null,
    depositStatus: refundStatus ? String(refundStatus) : null,
    paymentStatus: raw.payment?.paymentStatus ?? raw.payment?.payment_status ?? null,
  };
}

function rowsFrom(response, primaryKey) {
  if (Array.isArray(response?.[primaryKey])) return response[primaryKey];
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.items)) return response.items;
  return Array.isArray(response) ? response : [];
}

export function normalizeBidderWin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const installments = Array.isArray(raw.installments)
    ? raw.installments.map((item) => ({
        paymentId: toId(item.paymentId ?? item.payment_id),
        paymentType: item.paymentType ?? item.payment_type,
        paymentStatus: String(item.paymentStatus ?? item.payment_status ?? 'PENDING').toUpperCase(),
        amount: item.amount,
        dueDate: item.dueDate ?? item.due_date ?? null,
        paymentDate: item.paymentDate ?? item.payment_date ?? null,
        transactionReference: item.transactionReference ?? item.transaction_reference ?? null,
      }))
    : [];
  const status = String(raw.listingStatus ?? raw.listing_status ?? '').toUpperCase();
  return {
    ...raw,
    winId: toId(raw.winId ?? raw.listingId ?? raw.listing_id),
    listingId: toId(raw.listingId ?? raw.listing_id ?? raw.winId),
    itemTitle: raw.itemTitle ?? raw.lotTitle ?? raw.lotType ?? `Listing ${raw.listingId ?? raw.listing_id ?? ''}`,
    sessionTitle: raw.sessionTitle ?? `Auction session ${raw.sessionId ?? raw.session_id ?? ''}`,
    winningBid: raw.winningPrice ?? raw.winning_price ?? raw.winningBid ?? 0,
    sellerApproval: raw.sellerApproval ?? raw.approvalStatus ?? raw.approval_status ?? (status === 'PENDING_APPROVAL' ? 'PENDING_APPROVAL' : 'APPROVED'),
    listingStatus: status,
    paymentStatus: installments.length && installments.every((item) => item.paymentStatus === 'PAID') ? 'PAID' : 'PENDING',
    balanceDue: installments.filter((item) => item.paymentStatus !== 'PAID').reduce((sum, item) => sum + Number(item.amount || 0), 0),
    installments,
  };
}

export function normalizeDeposit(raw) {
  const participation = normalizeParticipation(raw);
  if (!participation) return null;
  const payment = raw.payment ?? {};
  return {
    depositId: toId(payment.paymentId ?? payment.payment_id ?? participation.sessionId),
    sessionId: participation.sessionId,
    reference: payment.transactionReference ?? payment.transaction_reference ?? '',
    amount: payment.amount ?? raw.session?.depositAmount ?? raw.session?.deposit_amount ?? 0,
    status: participation.refundStatus ?? 'HELD',
    paymentStatus: payment.paymentStatus ?? payment.payment_status ?? null,
    lastUpdated: payment.paymentDate ?? payment.payment_date ?? raw.registration?.registerDate ?? null,
  };
}

export async function fetchMyParticipations({ page = 1, limit = 20, signal } = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    const data = typeof mock.fetchMyParticipations === 'function' ? await mock.fetchMyParticipations() : [];
    return { items: data.map(normalizeParticipation).filter(Boolean), pagination: normalizePagination(null, page, limit, data.length) };
  }
  const response = await apiRequest(`/api/users/me/participations${buildQueryString({ page, limit })}`, { signal });
  const items = rowsFrom(response, 'items').map(normalizeParticipation).filter(Boolean);
  return { items, pagination: normalizePagination(response?.pagination, page, limit, items.length) };
}

export async function fetchAuctionSessions(filters = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    const all = await mock.fetchAuctionSessions();
    const filtered = sessionsMatchFilters(all, filters);
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const data = filtered.slice((page - 1) * limit, page * limit);
    return { data, pagination: normalizePagination({ page, limit, totalItems: filtered.length }, page, limit, data.length) };
  }

  const { page = 1, limit = 20, signal } = filters;
  const response = await apiRequest(`/api/sessions${buildQueryString({ page, limit })}`, { signal });
  const sessions = rowsFrom(response, 'data').map(normalizeSession).filter(Boolean);
  return { data: sessions, pagination: normalizePagination(response?.pagination, page, limit, sessions.length) };
}

export async function fetchSessionParticipation(sessionId, { signal } = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchSessionParticipation(sessionId);
  }
  return apiRequest(
    `/api/sessions/${encodeURIComponent(sessionId)}/participation`,
    { signal },
  );
}

export async function registerForSession(sessionId, user) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.registerForSession(sessionId, user);
  }
  return apiRequest(
    `/api/sessions/${encodeURIComponent(sessionId)}/register`,
    { method: 'POST' },
  );
}

export async function placeBid(sessionId, listingId, amount, user, options = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.placeBid(sessionId, listingId, amount, user, options);
  }
  // The real route is POST /api/listings/:listingId/bids. The payload uses
  // bidAmount (and confirmSelfOutbid for self-outbids).
  return apiRequest(
    `/api/listings/${encodeURIComponent(listingId)}/bids`,
    {
      method: 'POST',
      body: {
        bidAmount: Number(amount),
        ...(options?.confirmSelfOutbid
          ? { confirmSelfOutbid: true }
          : {}),
      },
    },
  );
}

export async function fetchMyWins({ page = 1, limit = 20, listingStatus, signal } = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    const wins = await mock.fetchMyWins();
    return { data: wins.map(normalizeBidderWin).filter(Boolean), pagination: normalizePagination(null, page, limit, wins.length) };
  }
  const response = await apiRequest(`/api/users/me/wins${buildQueryString({ page, limit, listingStatus })}`, { signal });
  const rows = rowsFrom(response, 'data').map(normalizeBidderWin).filter(Boolean);
  return { data: rows, pagination: normalizePagination(response?.pagination, page, limit, rows.length) };
}

export async function fetchPaymentDetail(paymentId, { signal } = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchPaymentDetail(paymentId);
  }
  return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}`, { signal });
}

export async function payInstallment(paymentId) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.payInstallment(paymentId);
  }
  return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}/pay`, { method: 'POST' });
}

export async function fetchMyReleasePasses({ page = 1, limit = 20, signal } = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    const data = await mock.fetchMyReleasePasses();
    return { data, pagination: normalizePagination(null, page, limit, data.length) };
  }
  const response = await apiRequest(`/api/users/me/release-passes${buildQueryString({ page, limit })}`, { signal });
  const data = rowsFrom(response, 'data').map((pass) => ({
    ...pass,
    verificationCode: pass.verificationCode ?? pass.releasePassCode ?? null,
    status: pass.status ?? pass.releaseStatus ?? null,
    passNumber: pass.passNumber ?? pass.releasePassId ?? null,
  }));
  return { data, pagination: normalizePagination(response?.pagination, page, limit, data.length) };
}

export async function fetchMyDeposits(options = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    const all = await mock.fetchMyDeposits();
    const page = options.page ?? 1;
    const limit = options.limit ?? 20;
    const data = all.slice((page - 1) * limit, page * limit);
    return { data, pagination: normalizePagination({ page, limit, totalItems: all.length }, page, limit, data.length) };
  }
  const result = await fetchMyParticipations(options);
  return { data: result.items.map(normalizeDeposit).filter(Boolean), pagination: result.pagination };
}

export async function fetchListingReleasePass(listingId, { signal } = {}) {
  return apiRequest(`/api/listings/${encodeURIComponent(listingId)}/release-pass`, { signal });
}
