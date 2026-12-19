// Isolated in-memory mock adapter for the bidder dashboard.
//
// Mock mode is only active when the frontend is built in DEV mode with
// VITE_BIDDER_MOCK=true (see api/bidder.js). All state is in-memory and is
// reset when the page reloads.

import {
  DEMO_MODE_BANNER,
  evaluateBidderEligibility,
  resolveEligibilityUser,
  validateBidAmount,
} from './bidder.js';

// Re-exported for backwards compatibility; the canonical value lives in
// bidder.js so the dashboard can import it without pulling in mock code.
export { DEMO_MODE_BANNER };

const now = () => new Date().toISOString();

function isoDaysFromNow(days) {
  return new Date(Date.now() + days * 86400000).toISOString();
}

function buildInitialFixtures() {
  return {
    sessions: [
  {
    sessionId: 'SES-2026-014',
    title: 'Ministry of Finance — Surplus Government Fleet Vehicles',
    authority: 'General Authority for Government Services (GAGS)',
    location: 'El Katameya Central Depot, New Cairo',
    status: 'OPEN',
    statusRaw: 'LIVE',
    startTime: isoDaysFromNow(-1),
    endTime: isoDaysFromNow(3),
    endsAt: isoDaysFromNow(3),
    depositRequired: 50000,
    allowedBidderTypes: ['INDIVIDUAL', 'DEALER'],
    registered: true,
    depositStatus: 'HELD',
    items: [
      {
        itemId: 'LOT-401',
        listingId: 'LIST-401',
        status: 'LIVE',
        lotNumber: 'Lot #01',
        title: '2021 Toyota Corolla Sedan (Fleet Maintenance Verified)',
        category: 'Vehicles',
        condition: 'Good — Inspection Report #GAGS-882',
        startingPrice: 480000,
        minBidIncrement: 10000,
        highestBid: 540000,
        highestBidderLabel: 'Bidder #1042',
        bidCount: 7,
        isUserHighest: false,
      },
      {
        itemId: 'LOT-402',
        listingId: 'LIST-402',
        status: 'LIVE',
        lotNumber: 'Lot #02',
        title: '2020 Mitsubishi L200 Double Cab 4x4 Pickup',
        category: 'Vehicles',
        condition: 'Very Good — 68,400 km',
        startingPrice: 620000,
        minBidIncrement: 15000,
        highestBid: 665000,
        highestBidderLabel: 'You',
        bidCount: 4,
        isUserHighest: true,
      },
    ],
  },
  {
    sessionId: 'SES-2026-019',
    title: 'Alexandria & Port Said Customs — Commercial Machinery Lots',
    authority: 'Egyptian Customs Authority',
    location: 'Port Said West Storage Yard',
    status: 'UPCOMING',
    statusRaw: 'SCHEDULED',
    startTime: isoDaysFromNow(2),
    endTime: isoDaysFromNow(6),
    endsAt: isoDaysFromNow(6),
    depositRequired: 100000,
    allowedBidderTypes: ['DEALER', 'INDIVIDUAL'],
    registered: false,
    depositStatus: null,
    items: [
      {
        itemId: 'LOT-511',
        listingId: 'LIST-511',
        status: 'LIVE',
        lotNumber: 'Lot #11',
        title: 'Caterpillar 3-Ton Diesel Forklift (Customs Lot #PS-19)',
        category: 'Heavy Equipment',
        condition: 'Operational — As-Is',
        startingPrice: 850000,
        minBidIncrement: 25000,
        highestBid: 900000,
        highestBidderLabel: 'Dealer #208',
        bidCount: 3,
        isUserHighest: false,
      },
      {
        itemId: 'LOT-512',
        listingId: 'LIST-512',
        status: 'LIVE',
        lotNumber: 'Lot #12',
        title: 'Perkins 250 kVA Standby Diesel Generator',
        category: 'Industrial',
        condition: 'Unused Surplus',
        startingPrice: 1200000,
        minBidIncrement: 50000,
        highestBid: 0,
        highestBidderLabel: null,
        bidCount: 0,
        isUserHighest: false,
      },
    ],
  },
  {
    sessionId: 'SES-2026-022',
    title: 'New Administrative Capital — Surplus Office & IT Assets',
    authority: 'Ministry of Communications & IT',
    location: 'Badr Logistics Warehouse, Cairo',
    status: 'UPCOMING',
    statusRaw: 'SCHEDULED',
    startTime: isoDaysFromNow(5),
    endTime: isoDaysFromNow(11),
    endsAt: isoDaysFromNow(11),
    depositRequired: 15000,
    allowedBidderTypes: ['INDIVIDUAL', 'DEALER'],
    registered: false,
    depositStatus: null,
    items: [
      {
        itemId: 'LOT-601',
        listingId: 'LIST-601',
        status: 'PENDING_APPROVAL',
        lotNumber: 'Lot #01',
        title: 'Batch of 40 Dell OptiPlex Workstations (Wiped, Tested)',
        category: 'IT Equipment',
        condition: 'Grade A Refurbished',
        startingPrice: 180000,
        minBidIncrement: 5000,
        highestBid: 0,
        highestBidderLabel: null,
        bidCount: 0,
        isUserHighest: false,
      },
    ],
  },
// Sample deposits spanning every participation refund status.
    ],
    deposits: [
  {
    depositId: 'DEP-1001',
    sessionId: 'SES-2026-014',
    reference: 'DEP-REF-1001',
    amount: 50000,
    status: 'HELD',
    lastUpdated: isoDaysFromNow(-16),
  },
  {
    depositId: 'DEP-1002',
    sessionId: 'SES-2026-019',
    reference: 'DEP-REF-1002',
    amount: 100000,
    status: 'ELIGIBLE',
    lastUpdated: isoDaysFromNow(-15),
  },
  {
    depositId: 'DEP-1003',
    sessionId: 'SES-2026-022',
    reference: 'DEP-REF-1003',
    amount: 15000,
    status: 'REFUNDED',
    lastUpdated: isoDaysFromNow(-27),
  },
  {
    depositId: 'DEP-1004',
    sessionId: 'SES-2026-014',
    reference: 'DEP-REF-1004',
    amount: 50000,
    status: 'FORFEITED',
    lastUpdated: isoDaysFromNow(-32),
  },
// Sample wins (won by the demo bidder).
    ],
    wins: [
  {
    winId: 'WIN-9001',
    listingId: 'LIST-402',
    itemId: 'LOT-402',
    itemTitle: '2020 Mitsubishi L200 Double Cab 4x4 Pickup',
    sessionId: 'SES-2026-014',
    sessionTitle: 'Ministry of Finance — Surplus Government Fleet Vehicles',
    winningBid: 665000,
    depositApplied: 50000,
    balanceDue: 615000,
    sellerApproval: 'PENDING_APPROVAL',
    paymentStatus: 'PENDING',
    paymentDeadline: isoDaysFromNow(8),
    installments: [],
  },
  {
    winId: 'WIN-9002',
    listingId: 'LIST-401',
    itemId: 'LOT-401',
    itemTitle: '2021 Toyota Corolla Sedan (Fleet Maintenance Verified)',
    sessionId: 'SES-2026-014',
    sessionTitle: 'Ministry of Finance — Surplus Government Fleet Vehicles',
    winningBid: 540000,
    depositApplied: 50000,
    balanceDue: 490000,
    sellerApproval: 'APPROVED',
    paymentStatus: 'PENDING',
    paymentDeadline: isoDaysFromNow(7),
    installments: [
      { paymentId: 'DEMO-PAY-9002-DP', paymentType: 'DOWN_PAYMENT', paymentStatus: 'PENDING', amount: '162000.00', dueDate: isoDaysFromNow(7), transactionReference: null },
      { paymentId: 'DEMO-PAY-9002-FB', paymentType: 'FINAL_BALANCE', paymentStatus: 'PENDING', amount: '378000.00', dueDate: isoDaysFromNow(30), transactionReference: null },
    ],
  },
// Sample release passes (simulated; never presented as real permits).
    ],
    releasePasses: [
  {
    passNumber: 1,
    verificationCode: 'DEMO-PASS-0001',
    itemTitle: 'Settled Lot LOT-399',
    sessionTitle: 'Ministry of Finance — Surplus Government Fleet Vehicles',
    issuingAuthority: 'Ministry of Finance — Simulated Demo Authority',
    pickupLocation: 'El Katameya Central Depot, New Cairo',
    issueDate: isoDaysFromNow(-12),
    expirationDate: isoDaysFromNow(19),
    status: 'ACTIVE',
  },
  {
    passNumber: 2,
    verificationCode: 'DEMO-PASS-0002',
    itemTitle: 'Settled Lot LOT-398',
    sessionTitle: 'Ministry of Finance — Surplus Government Fleet Vehicles',
    issuingAuthority: 'Ministry of Finance — Simulated Demo Authority',
    pickupLocation: 'El Katameya Central Depot, New Cairo',
    issueDate: isoDaysFromNow(-11),
    expirationDate: isoDaysFromNow(20),
    status: 'ACTIVE',
    },
    ],
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// Mutable in-memory state. All reads return clones; nothing is persisted.
// State is cloned from the static fixtures so demo mutations never change
// the fixture objects themselves (reset restores the exact fixtures).
const initialFixtures = buildInitialFixtures();
const state = {
  sessions: clone(initialFixtures.sessions),
  deposits: clone(initialFixtures.deposits),
  wins: clone(initialFixtures.wins),
  releasePasses: clone(initialFixtures.releasePasses),
  registrations: {}, // sessionId -> { sessionId, userId }
  userRegistrations: {}, // userId -> [sessionId]
  bidHistory: {}, // listingId -> [ { amount, bidderLabel } ]
};

function findSession(sessionId) {
  return state.sessions.find((s) => s.sessionId === sessionId) || null;
}

function findListing(sessionId, listingId) {
  const session = findSession(sessionId);
  if (!session) return null;
  return (
    session.items.find(
      (item) => String(item.listingId) === String(listingId) ||
        String(item.itemId) === String(listingId),
    ) || null
  );
}

function ensureEligible(user, session) {
  const effectiveUser = resolveEligibilityUser(user);
  const evaluation = evaluateBidderEligibility(effectiveUser, session);
  if (!evaluation.eligible) {
    const reasons = evaluation.checks
      .filter((check) => !check.passed)
      .map((check) => check.reason)
      .join(' ');
    throw new Error(reasons || 'Bidder is not eligible for this session.');
  }
}

function getUserId(user) {
  return String(user?.userId ?? user?.username ?? 'demo-user');
}

function isUserRegisteredForSession(user, sessionId) {
  const userId = getUserId(user);
  const regs = state.userRegistrations[userId];
  if (regs && regs.includes(sessionId)) return true;
  // Only honor the initial demo-seeded registration when no other user has overridden it.
  const reg = state.registrations[sessionId];
  if (reg) return reg.userId === userId;
  const session = findSession(sessionId);
  return Boolean(session?.registered);
}

// ---------------------------------------------------------------------------
// Mock adapter API.
// ---------------------------------------------------------------------------

export const mockBidderApi = {
  async fetchAuctionSessions(filters = {}) {
    let sessions = state.sessions.map(clone);
    // Apply search/status filters the same way the API adapter does.
    const search = typeof filters.search === 'string' ? filters.search.trim().toLowerCase() : '';
    const statusFilter =
      filters.status && filters.status !== 'ALL' ? String(filters.status).toUpperCase() : null;
    return sessions
      .filter((session) => {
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
      })
      .map((session) => ({
        ...session,
        items: (session.items || []).map(clone),
      }));
  },

  async fetchSessionParticipation(sessionId) {
    const session = findSession(sessionId);
    const registration = state.registrations[sessionId] || null;
    if (!registration && !session?.registered) {
      return null;
    }
    return {
      sessionId,
      status: 'REGISTERED',
      userId: registration?.userId ?? 'demo-user',
      refundStatus: session?.depositStatus || null,
    };
  },

  async fetchMyParticipations() {
    const result = [];
    for (const session of state.sessions) {
      const registration = state.registrations[session.sessionId] || null;
      if (!registration && !session.registered) continue;
      result.push({
        sessionId: session.sessionId,
        status: 'REGISTERED',
        userId: registration?.userId ?? 'demo-user',
        refundStatus: session.depositStatus || null,
        depositStatus: session.depositStatus || null,
      });
    }
    return clone(result);
  },

  async registerForSession(sessionId, user) {
    if (!user) throw new Error('You must be signed in to register.');
    const session = findSession(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found.`);
    ensureEligible(user, session);
    if (session.registered) {
      throw new Error('This session is already registered.');
    }
    if (!isUserRegisteredForSession(user, sessionId)) {
      if (!(session.status === 'OPEN' || session.status === 'SCHEDULED' || session.status === 'UPCOMING')) {
        throw new Error(`Session ${sessionId} is not accepting registrations.`);
      }
    }
    // Mark the session as registered and add a HELD deposit.
    session.registered = true;
    session.depositStatus = 'HELD';
    const userId = String(user.userId ?? user.username ?? 'unknown');
    if (!state.userRegistrations[userId]) state.userRegistrations[userId] = [];
    if (!state.userRegistrations[userId].includes(sessionId)) {
      state.userRegistrations[userId].push(sessionId);
    }
    state.registrations[sessionId] = { sessionId, userId };

    const deposit = {
      depositId: `DEP-${String(state.deposits.length + 1000 + 1)}`,
      sessionId,
      reference: `DEP-REF-${state.deposits.length + 1001}`,
      amount: session.depositRequired,
      status: 'HELD',
      lastUpdated: now(),
    };
    state.deposits.push(deposit);

    return {
      sessionId,
      status: 'REGISTERED',
      depositStatus: 'HELD',
      deposit,
    };
  },

  async placeBid(sessionId, listingId, amount, user, options = {}) {
    if (!user) throw new Error('You must be signed in to place a bid.');
    if (!Number.isFinite(Number(amount))) {
      throw new Error('Enter a numeric bid amount.');
    }
    const session = findSession(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found.`);
    const listing = findListing(sessionId, listingId);
    if (!listing) throw new Error(`Listing ${listingId} not found.`);
    ensureEligible(user, session);
    if (!isUserRegisteredForSession(user, sessionId)) {
      throw new Error('You must register for this session before bidding.');
    }
    if (session.status !== 'OPEN') {
      throw new Error('This session is not open for bids.');
    }
    // Validate the amount (minimum, numeric) before touching state.
    const validation = validateBidAmount(listing, Number(amount));
    if (!validation.valid) throw new Error(validation.error);
    const bidderLabel = String(user.username ?? user.userId ?? 'Bidder');
    if (options?.confirmSelfOutbid !== true) {
      const current = listing.highestBidderLabel;
      if (
        listing.isUserHighest ||
        current === 'You' ||
        (current && String(current) === bidderLabel)
      ) {
        throw new Error('Confirm before raising your own highest bid.');
      }
    }
    const nextBid = Number(amount);
    if (!Array.isArray(state.bidHistory[String(listing.listingId)])) {
      state.bidHistory[String(listing.listingId)] = [];
    }
    state.bidHistory[String(listing.listingId)].push({
      amount: nextBid,
      bidderLabel: user.username ?? user.userId ?? 'Bidder',
    });
    if (nextBid > listing.highestBid) {
      listing.highestBid = nextBid;
      listing.highestBidderLabel = user.username ?? user.userId ?? 'Bidder';
    }
    listing.bidCount = (Number(listing.bidCount) || 0) + 1;
    listing.isUserHighest = Boolean(listing.highestBidderLabel) &&
      String(listing.highestBidderLabel) === String(user.username ?? user.userId ?? '');
    return {
      listingId: listing.listingId,
      bidAmount: nextBid,
      highestBid: listing.highestBid,
      bidCount: listing.bidCount,
    };
  },

  async fetchMyWins() {
    // Wins are derived from mock bid state: the current highest bidder of
    // each listing wins that listing.
    for (const session of state.sessions) {
      for (const listing of session.items || []) {
        if (!listing.isUserHighest || !listing.highestBidderLabel) continue;
        // Sample wins already cover these listings.
        if (state.wins.some((w) => w.itemId === listing.itemId)) continue;
        const registration = state.registrations[session.sessionId] || null;
        const depositApplied = registration ? session.depositRequired : 0;
        state.wins.push({
          winId: `WIN-${listing.listingId}`,
          listingId: listing.listingId,
          itemId: listing.itemId,
          itemTitle: listing.title,
          sessionId: session.sessionId,
          sessionTitle: session.title,
          winningBid: listing.highestBid,
          depositApplied,
          balanceDue: Math.max(0, listing.highestBid - depositApplied),
          sellerApproval: 'PENDING_APPROVAL',
          paymentStatus: 'PENDING',
          paymentDeadline: session.endsAt || isoDaysFromNow(7),
        });
      }
    }
    // Keep sample wins (the demo bidder already won two lots). Clone so
    // callers cannot mutate mock state through the returned objects.
    return clone(state.wins);
  },

  async fetchPaymentDetail(paymentId) {
    const installment = state.wins.flatMap((win) => win.installments || []).find((row) => row.paymentId === paymentId);
    if (!installment) throw new Error(`Payment ${paymentId} not found.`);
    return clone(installment);
  },

  async payInstallment(paymentId) {
    const installment = state.wins.flatMap((win) => win.installments || []).find((row) => row.paymentId === paymentId);
    if (!installment) throw new Error(`Payment ${paymentId} not found.`);
    if (installment.paymentStatus === 'PAID') throw new Error('This installment has already been paid.');
    installment.paymentStatus = 'PAID';
    installment.paymentDate = now();
    installment.transactionReference = `SIM-LEDGER-${paymentId}`;
    const win = state.wins.find((item) => (item.installments || []).includes(installment));
    if (win && win.installments.every((row) => row.paymentStatus === 'PAID')) {
      win.paymentStatus = 'PAID';
      win.balanceDue = 0;
      const session = findSession(win.sessionId);
      await mockBidderApi.createReleasePass({ itemTitle: win.itemTitle, sessionTitle: win.sessionTitle, pickupLocation: session?.location });
    }
    return clone(installment);
  },

  async fetchMyReleasePasses() {
    return clone(state.releasePasses);
  },

  async createReleasePass({ itemTitle, sessionTitle, pickupLocation }) {
    const pass = {
      passNumber: state.releasePasses.length + 1,
      verificationCode: `DEMO-PASS-${String(state.releasePasses.length + 1).padStart(4, '0')}`,
      itemTitle: itemTitle || 'Auction item',
      sessionTitle: sessionTitle || 'Auction session',
      issuingAuthority: 'Ministry of Finance — Simulated Demo Authority',
      pickupLocation: pickupLocation || 'Central depot',
      issueDate: now(),
      expirationDate: isoDaysFromNow(30),
      status: 'ACTIVE',
    };
    state.releasePasses.push(pass);
    return clone(pass);
  },

  async fetchMyDeposits() {
    return clone(state.deposits);
  },
};

// Reset the in-memory mock state (used by tests).
export function resetBidderMock() {
  const fixtures = buildInitialFixtures();
  state.sessions = clone(fixtures.sessions);
  state.deposits = clone(fixtures.deposits);
  state.wins = clone(fixtures.wins);
  state.releasePasses = clone(fixtures.releasePasses);
  state.registrations = {};
  state.userRegistrations = {};
  state.bidHistory = {};
}
