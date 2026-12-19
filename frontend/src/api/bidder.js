import { apiRequest } from './client.js';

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

function notImplemented(endpoint) {
  return new ApiNotImplementedError(
    `${endpoint} is not implemented by the current backend. ` +
      'Bidder dashboard functionality in mock mode is simulated and no real ' +
      'transaction is performed.',
  );
}

// ---------------------------------------------------------------------------
// Session status mapping.
//
// Real backend session statuses (backend/src/config/constants.js):
//   DRAFT, PENDING_APPROVAL, SCHEDULED, LIVE, SUSPENDED, CLOSED, CANCELLED
// Presentation statuses used by the bidder UI:
//   SCHEDULED -> UPCOMING, LIVE -> OPEN, CLOSED/CANCELLED/SUSPENDED -> CLOSED
// ---------------------------------------------------------------------------

const NON_JOINABLE_RAW_STATUSES = new Set([
  'DRAFT',
  'PENDING_APPROVAL',
  'SUSPENDED',
  'CLOSED',
  'CANCELLED',
]);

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

  return ['SCHEDULED', 'UPCOMING'].includes(value);
}

export function canRegisterForSession(session) {
  if (!session || session.registered) {
    return false;
  }

  const status = session.statusRaw ?? session.status;

  if (!sessionAcceptsRegistrations(status)) {
    return false;
  }

  const now = Date.now();
  const startTime = session.startsAt ?? session.startTime;
  const endTime = session.endsAt ?? session.endTime;

  if (startTime && Date.parse(startTime) <= now) {
    return false;
  }

  if (endTime && Date.parse(endTime) <= now) {
    return false;
  }

  return true;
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

  const rawStatus = String(
    session?.statusRaw ?? session?.status ?? '',
  ).toUpperCase();
  if (session) {
    const alreadyRegistered = Boolean(session.registered);
    const sessionActive =
      ['SCHEDULED', 'UPCOMING', 'LIVE', 'OPEN'].includes(rawStatus) &&
      !NON_JOINABLE_RAW_STATUSES.has(rawStatus);
    const hasEnded =
      Boolean(session.endsAt) &&
      Date.parse(session.endsAt) <= Date.now();
    const allowed = alreadyRegistered
      ? sessionActive && !hasEnded
      : canRegisterForSession(session);

    checks.push({
      key: 'sessionStatus',
      passed: allowed,
      reason: alreadyRegistered
        ? allowed
          ? 'Registration completed successfully.'
          : 'This session is no longer accepting bids.'
        : allowed
          ? 'Session is open for registration.'
          : 'Registration closes when the auction starts.',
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
    lotNumber: listing?.lotNumber ? String(listing.lotNumber) : lotId? `Lot #${lotId}`: '—',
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
  const startsAt = raw.startsAt ?? raw.startTime ?? null;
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
    startsAt,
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
    sessionId,
    status: 'REGISTERED',
    userId: registration.bidderId ?? registration.userId ?? raw.userId ?? null,
    refundStatus: refundStatus ? String(refundStatus) : null,
    depositStatus: refundStatus ? String(refundStatus) : null,
  };
}

const MAX_PAGINATION_PAGES = 10;

async function fetchAllPages(basePath, extractItems, maxPages = MAX_PAGINATION_PAGES) {
  const all = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const separator = basePath.includes('?') ? '&' : '?';
    const body = await apiRequest(`${basePath}${separator}page=${page}&limit=100`);
    const items = extractItems(body);
    all.push(...items);
    if (!body?.pagination?.hasNextPage) {
      break;
    }
  }
  return all;
}

export async function fetchMyParticipations() {
  if (isMockMode()) {
    const mock = await loadMockApi();
    if (typeof mock.fetchMyParticipations === 'function') {
      return mock.fetchMyParticipations();
    }
    return [];
  }
  // Real backend: GET /api/users/me/participations?page&limit returns
  // { items: [...], pagination } (participations.routes.js/service.js).
  const rawList = await fetchAllPages('/api/users/me/participations', (body) =>
    Array.isArray(body?.items)
      ? body.items
      : Array.isArray(body?.data)
        ? body.data
        : Array.isArray(body)
          ? body
          : [],
  );
  return rawList.map(normalizeParticipation).filter(Boolean);
}
async function enrichAuctionListings(sessions) {
  const listings = sessions.flatMap(
    (session) => session.items || [],
  );

  const batchSize = 6;

  for (let offset = 0; offset < listings.length; offset += batchSize) {
    const batch = listings.slice(offset, offset + batchSize);
    await Promise.all(
      batch.map(async (listing) => {
        if (!listing.listingId) return;

        try {
          const detail = await apiRequest(
            `/api/listings/${encodeURIComponent(listing.listingId)}`,
          );

          const lot = detail?.lot;

          if (!lot) return;

          const items = Array.isArray(lot.items)
            ? lot.items
            : [];

          const firstItem = items[0];

          const itemWithPhoto = items.find(
            (item) =>
              typeof item.photoUrl === 'string' &&
              /^https?:\/\//i.test(item.photoUrl),
          );

          listing.lotId = String(lot.lotId);
          listing.lotNumber = `Lot #${lot.lotId}`;

          listing.category =
            lot.lotType ?? listing.category;

          listing.title =
            firstItem?.description ?? listing.title;

          listing.condition =
            firstItem?.condition ?? listing.condition;

          listing.itemId =
            firstItem?.itemId != null
              ? String(firstItem.itemId)
              : listing.itemId;

          listing.photoUrl =
            itemWithPhoto?.photoUrl ?? null;

          listing.storageSiteName =
            lot.storageSite?.yardName ?? null;

          listing.itemCount = items.length;

          if (detail.bidSummary) {
            listing.highestBid = toNumber(
              detail.bidSummary.highestBidAmount,
            );

            listing.bidCount = toNumber(
              detail.bidSummary.bidCount,
            );
          }
        } catch {
          // Keep the listing visible if details cannot be loaded.
        }
      }),
    );
  }

  return sessions;
}
export async function fetchAuctionSessions(filters = {}) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchAuctionSessions(filters);
  }

  // The live backend exposes GET /api/sessions (paginated). Status and search
  // filtering are applied on the normalized data because the route has no
  // such query parameters.
  const rawList = await fetchAllPages('/api/sessions', (body) =>
    Array.isArray(body?.data)
      ? body.data
      : Array.isArray(body)
        ? body
        : [],
  );
  const sessions = rawList.map(normalizeSession).filter(Boolean);
  // Merge the bidder's own participations (registration + refund status)
  // in one request instead of per-session participation calls. A failure
  // here must not suppress the session list itself.
  try {
    const participations = await fetchMyParticipations();
    if (Array.isArray(participations) && participations.length) {
      const bySession = new Map(
        participations.filter(Boolean).map((p) => [String(p.sessionId), p]),
      );
      for (const session of sessions) {
        const participation = bySession.get(String(session.sessionId));
        if (participation) {
          session.registered = true;
          session.depositStatus =
            participation.refundStatus ?? participation.depositStatus ?? session.depositStatus;
        }
      }
    }
  } catch {
    // Registration state is best-effort enrichment of the session list.
  }
  const filteredSessions = sessionsMatchFilters(sessions,filters,);
  return enrichAuctionListings(filteredSessions);
}

export async function fetchSessionParticipation(sessionId) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchSessionParticipation(sessionId);
  }
  return apiRequest(
    `/api/sessions/${encodeURIComponent(sessionId)}/participation`,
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

function normalizeWonListing(raw) {
  const listingId = toId(raw.listingId);
  const listingStatus = raw.listingStatus;
  const installments = Array.isArray(raw.installments) ? raw.installments : [];
  const nextType = listingStatus === 'AWAITING_DOWN_PAYMENT'
    ? 'DOWN_PAYMENT'
    : listingStatus === 'AWAITING_FINAL_PAYMENT'
      ? 'FINAL_BALANCE'
      : null;
  const nextPayment = installments.find((p) =>
    p.paymentType === nextType && p.paymentStatus === 'PENDING'
  ) ?? null;
  const canPay = Boolean(
    nextPayment?.paymentId &&
    (!nextPayment.dueDate || Date.parse(nextPayment.dueDate) > Date.now())
  );
  return {
    winId: listingId,
    listingId,
    itemTitle: `Lot #${raw.lotId} (${raw.lotType})`,
    sessionTitle: `Auction session ${raw.sessionId}`,
    winningBid: toNumber(raw.winningPrice),
    sellerApproval: raw.approvalStatus === 'PENDING' ? 'PENDING_APPROVAL' : raw.approvalStatus,
    paymentStatus: listingStatus === 'PAID' ? 'PAID' : nextPayment?.paymentStatus ?? listingStatus,
    listingStatus,
    installments,
    nextPayment,
    canPay,
    balanceDue: installments.filter((p) => p.paymentStatus === 'PENDING')
      .reduce((total, p) => total + toNumber(p.amount), 0),
    paymentDeadline: nextPayment?.dueDate ?? null,
    nextAmount: nextPayment ? toNumber(nextPayment.amount) : null,
  };
}

function extractRows(body) {
  return Array.isArray(body?.data) ? body.data : Array.isArray(body?.items) ? body.items : [];
}

async function enrichSettlementDetails(rows, apply) {
  for (let offset = 0; offset < rows.length; offset += 6) {
    await Promise.all(rows.slice(offset, offset + 6).map(async (row) => {
      try {
        const detail = await apiRequest(`/api/listings/${encodeURIComponent(row.listingId)}`);
        apply(row, detail?.lot);
      } catch {
        // Keep the genuine lot ID and settlement record when lot details fail.
      }
    }));
  }
  return rows;
}

export async function fetchMyWins() {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchMyWins();
  }
  const rows = await fetchAllPages('/api/users/me/wins', extractRows);
  return enrichSettlementDetails(rows.map(normalizeWonListing), (win, lot) => {
    win.itemTitle = lot?.items?.[0]?.description ?? win.itemTitle;
  });
}

export async function payForWin(winId, paymentDetails) {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.payForWin(winId, paymentDetails);
  }
  if (!winId) throw new Error('No pending installment is available.');
  return apiRequest(`/api/payments/${encodeURIComponent(winId)}/pay`, {
    method: 'POST',
  });
}

export async function fetchMyReleasePasses() {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchMyReleasePasses();
  }
  const rows = await fetchAllPages('/api/users/me/release-passes', extractRows);
  const passes = rows.map((raw) => ({
    listingId: toId(raw.listingId),
    passNumber: toId(raw.releasePassId),
    verificationCode: raw.releasePassCode,
    itemTitle: `Lot #${raw.lotId} (${raw.lotType})`,
    sessionTitle: `Auction session ${raw.sessionId}`,
    issuingAuthority: `Seller #${raw.sellerId}`,
    pickupLocation: '—',
    issueDate: raw.issueDate,
    status: raw.releaseStatus,
  }));
  return enrichSettlementDetails(passes, (pass, lot) => {
    pass.itemTitle = lot?.items?.[0]?.description ?? pass.itemTitle;
    pass.pickupLocation = [lot?.storageSite?.yardName, lot?.storageSite?.location]
      .filter(Boolean).join(' — ') || pass.pickupLocation;
  });
}

export async function fetchMyDeposits() {
  if (isMockMode()) {
    const mock = await loadMockApi();
    return mock.fetchMyDeposits();
  }
  const rows = await fetchAllPages('/api/users/me/participations', extractRows);
  return rows.filter((row) => row.payment?.paymentId != null).map((row) => ({
    depositId: toId(row.payment.paymentId),
    sessionId: toId(row.registration.sessionId),
    reference: row.payment.transactionReference ?? '—',
    amount: toNumber(row.payment.amount),
    status: row.registration.refundStatus,
    lastUpdated: row.payment.paymentDate ?? row.registration.registerDate,
  }));
}