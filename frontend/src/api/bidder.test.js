import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canSettleInstallment,
  evaluateBidderEligibility,
  fetchAuctionSessions,
  fetchMyDeposits,
  fetchMyWins,
  fetchMyReleasePasses,
  fetchMyParticipations,
  isSelfOutbidConfirmationError,
  minimumNextBid,
  normalizeParticipation,
  getRegistrationEligibility,
  normalizeSession,
  parseTaxCardExpiryUtc,
  placeBid,
  sessionAcceptsRegistrations,
  registerForSession,
  sessionDisplayStatus,
  validateBidAmount,
} from './bidder.js';
import { resetBidderMock } from './bidderMock.js';

const verifiedBidder = {
  userId: '1',
  email: 'bidder@example.com',
  username: 'bidder_one',
  userRole: 'BIDDER',
  accountStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  bidderType: 'INDIVIDUAL',
};

function userWith(overrides) {
  return { ...verifiedBidder, ...overrides };
}

function jsonResponse(body, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

beforeEach(() => {
  vi.stubEnv('VITE_BIDDER_MOCK', 'true');
  resetBidderMock();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function futureDateOnly(days = 365) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}
function pastDateOnly(days = 365) {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

describe('evaluateBidderEligibility', () => {
  it('fails when there is no user', () => {
    const result = evaluateBidderEligibility(null);
    expect(result.eligible).toBe(false);
    expect(result.checks[0].key).toBe('auth');
    expect(result.checks[0].passed).toBe(false);
  });

  it('fails for a non-bidder role', () => {
    const result = evaluateBidderEligibility(userWith({ userRole: 'SELLER' }));
    expect(result.eligible).toBe(false);
    expect(result.checks.find((c) => c.key === 'role').passed).toBe(false);
  });

  it('passes for an ACTIVE verified bidder without a session', () => {
    const result = evaluateBidderEligibility(verifiedBidder);
    expect(result.eligible).toBe(true);
    expect(result.checks.every((c) => c.passed)).toBe(true);
  });

  it('fails for a DEFAULTED account', () => {
    const result = evaluateBidderEligibility(
      userWith({ accountStatus: 'DEFAULTED' }),
    );
    expect(result.eligible).toBe(false);
    expect(result.checks.find((c) => c.key === 'accountStatus').passed).toBe(false);
  });

  it('fails for PENDING verification', () => {
    const result = evaluateBidderEligibility(
      userWith({ verificationStatus: 'PENDING' }),
    );
    expect(result.eligible).toBe(false);
    expect(result.checks.find((c) => c.key === 'verification').passed).toBe(false);
  });

  it('passes for a VERIFIED bidder', () => {
    expect(evaluateBidderEligibility(verifiedBidder).eligible).toBe(true);
  });

  it('fails for REJECTED verification', () => {
    const result = evaluateBidderEligibility(
      userWith({ verificationStatus: 'REJECTED' }),
    );
    expect(result.eligible).toBe(false);
  });

  it('fails for EXPIRED verification', () => {
    const result = evaluateBidderEligibility(
      userWith({ verificationStatus: 'EXPIRED' }),
    );
    expect(result.eligible).toBe(false);
  });

  it('fails for a dealer with an expired tax card', () => {
    const result = evaluateBidderEligibility(
      userWith({ bidderType: 'DEALER', taxCardExpiryDate: '2020-01-01' }),
    );
    expect(result.eligible).toBe(false);
    expect(result.checks.find((c) => c.key === 'taxCard').passed).toBe(false);
  });

  it('passes for a dealer with a valid tax card', () => {
    const result = evaluateBidderEligibility(
      userWith({ bidderType: 'DEALER', taxCardExpiryDate: futureDateOnly() }),
    );
    expect(result.eligible).toBe(true);
    expect(result.checks.find((c) => c.key === 'taxCard').passed).toBe(true);
  });

  it.each([
    ['future date-only', futureDateOnly(), true],
    ['expired date-only', pastDateOnly(), false],
    ['future ISO timestamp', new Date(Date.now() + 86400000).toISOString(), true],
    ['expired ISO timestamp', new Date(Date.now() - 86400000).toISOString(), false],
    ['invalid date', 'not-a-date', false],
    ['impossible date 2030-02-30', '2030-02-30', false],
    ['missing expiry', undefined, false],
    ['empty expiry', '', false],
  ])('dealer tax card: %s -> passed=%s', (_label, expiry, expected) => {
    const result = evaluateBidderEligibility(
      userWith({ bidderType: 'DEALER', taxCardExpiryDate: expiry }),
    );
    expect(result.checks.find((c) => c.key === 'taxCard').passed).toBe(expected);
  });

  it('parses date-only expiry at end-of-day UTC and rejects impossible dates', () => {
    const parsed = parseTaxCardExpiryUtc(futureDateOnly(10));
    expect(parsed.getUTCHours()).toBe(23);
    expect(parseTaxCardExpiryUtc('2030-02-30')).toBeNull();
    expect(parseTaxCardExpiryUtc('2026-13-01')).toBeNull();
    expect(parseTaxCardExpiryUtc(null)).toBeNull();
    expect(parseTaxCardExpiryUtc(12345)).toBeNull();
  });

  it('fails when the session restricts bidder types', () => {
    const result = evaluateBidderEligibility(verifiedBidder, {
      status: 'OPEN',
      allowedBidderTypes: ['DEALER'],
    });
    expect(result.eligible).toBe(false);
    expect(result.checks.find((c) => c.key === 'bidderType').passed).toBe(false);
  });

  it('keeps account eligibility separate from the session registration window', () => {
    const result = evaluateBidderEligibility(verifiedBidder, {
      status: 'CLOSED',
      allowedBidderTypes: ['INDIVIDUAL'],
    });
    expect(result.eligible).toBe(true);
    expect(getRegistrationEligibility({ statusRaw: 'LIVE' }, verifiedBidder, null).allowed).toBe(false);
  });
});

describe('session status mapping and bid validation', () => {
  it('maps SCHEDULED to UPCOMING', () => {
    expect(sessionDisplayStatus('SCHEDULED')).toBe('UPCOMING');
  });
  it('maps LIVE to OPEN', () => {
    expect(sessionDisplayStatus('LIVE')).toBe('OPEN');
  });
  it('keeps CLOSED', () => {
    expect(sessionDisplayStatus('CLOSED')).toBe('CLOSED');
  });

  it('computes the minimum valid next bid above the current highest bid', () => {
    expect(
      minimumNextBid({ startingPrice: 480000, minBidIncrement: 10000, highestBid: 540000 }),
    ).toBe(550000);
  });

  it('allows the starting price as the minimum when no bids exist', () => {
    expect(
      minimumNextBid({ startingPrice: 1200000, minBidIncrement: 50000, highestBid: 0 }),
    ).toBe(1200000);
  });

  it.each([
    [{ startingPrice: 480000, minBidIncrement: 10000, highestBid: 540000 }, 550000],
    [{ startingPrice: 620000, minBidIncrement: 15000, highestBid: 665000 }, 680000],
    [{ startingPrice: 620000, minBidIncrement: 15000, highestBid: 0 }, 620000],
    [{ starting_price: '480000', min_bid_increment: '10000', highest_bid: '540000' }, 550000],
    [{ startingPrice: '620000', minBidIncrement: '15000', highestBid: null }, 620000],
    [{ startingPrice: 100, minBidIncrement: 0, highestBid: 200 }, 201],
    [{ startingPrice: 1000, minBidIncrement: 100, highestBid: 500 }, 1000],
  ])('minimumNextBid(%o) = %s', (listing, expected) => {
    expect(minimumNextBid(listing)).toBe(expected);
  });

  it.each([
    ['DRAFT', false],
    ['PENDING_APPROVAL', false],
    ['SCHEDULED', true],
    ['LIVE', false],
    ['CLOSED', false],
    ['CANCELLED', false],
    ['SUSPENDED', false],
    ['SOMETHING_UNKNOWN', false],
    ['OPEN', false],
    ['UPCOMING', false],
  ])('raw status %s joinable=%s (eligibility by raw status)', (raw, expected) => {
    const result = evaluateBidderEligibility(verifiedBidder, {
      status: sessionDisplayStatus(raw),
      statusRaw: raw,
      allowedBidderTypes: ['INDIVIDUAL'],
    });
    expect(sessionAcceptsRegistrations(raw)).toBe(expected);
  });

  it('raw DRAFT displaying as UPCOMING is still ineligible', () => {
    expect(sessionDisplayStatus('DRAFT')).toBe('UPCOMING');
    const session = normalizeSession({ sessionId: 9, sessionStatus: 'DRAFT', depositAmount: 0, listings: [] });
    expect(session.status).toBe('UPCOMING');
    expect(session.statusRaw).toBe('DRAFT');
    expect(getRegistrationEligibility(session, verifiedBidder, null).allowed).toBe(false);
  });

  it('rejects a bid below the minimum', () => {
    const result = validateBidAmount(
      { startingPrice: 480000, minBidIncrement: 10000, highestBid: 540000 },
      540000,
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain('550,000');
  });

  it('accepts a bid at or above the minimum', () => {
    const result = validateBidAmount(
      { startingPrice: 480000, minBidIncrement: 10000, highestBid: 540000 },
      550000,
    );
    expect(result.valid).toBe(true);
  });

  it('rejects zero, negative and over-precise bids', () => {
    const listing = { startingPrice: 100, minBidIncrement: 1, highestBid: 0 };
    expect(validateBidAmount(listing, 0).valid).toBe(false);
    expect(validateBidAmount(listing, -5).valid).toBe(false);
    expect(validateBidAmount(listing, 100.123).valid).toBe(false);
    expect(validateBidAmount(listing, 100.123).error).toMatch(/two decimal places/);
    expect(validateBidAmount(listing, 100.25).valid).toBe(true);
  });

  it('detects the self-outbid confirmation error code in a 409 response', () => {
    const err = Object.assign(new Error('Confirm before raising your own bid.'), {
      status: 409,
      details: { code: 'SELF_OUTBID_CONFIRMATION_REQUIRED' },
    });
    expect(isSelfOutbidConfirmationError(err)).toBe(true);
    expect(isSelfOutbidConfirmationError(new Error('nope'))).toBe(false);
    expect(isSelfOutbidConfirmationError(null)).toBe(false);
  });
});

describe('normalizeSession', () => {
  it('maps a live backend session payload to the UI model', () => {
    const raw = {
      sessionId: 1,
      startTime: '2026-12-01T00:00:00Z',
      endTime: '2026-12-20T16:00:00Z',
      sessionStatus: 'SCHEDULED',
      depositAmount: 5000,
      sessionType: 'SINGLE_VEHICLES',
      sellerId: 1,
      listings: [
        {
          listingId: 10,
          lotId: 5,
          startingPrice: '1000',
          minBidIncrement: '100',
          listingStatus: 'SCHEDULED',
        },
      ],
    };
    const session = normalizeSession(raw);
    expect(session.status).toBe('UPCOMING');
    expect(session.depositRequired).toBe(5000);
    expect(session.items[0].listingId).toBe('10');
    expect(session.items[0].lotId).toBe('5');
    expect(session.items[0].itemId).toBe('5');
  });

  it('falls back itemId to listingId when no lotId is present', () => {
    const session = normalizeSession({
      sessionId: 2,
      listings: [{ listingId: 20 }],
    });
    expect(session.items[0].lotId).toBeNull();
    expect(session.items[0].itemId).toBe('20');
  });

  it('maps BULK_AND_SCRAP sessionType to DEALER-only bidders', () => {
    const session = normalizeSession({
      sessionId: 3,
      sessionStatus: 'LIVE',
      sessionType: 'BULK_AND_SCRAP',
      listings: [],
    });
    expect(session.sessionType).toBe('BULK_AND_SCRAP');
    expect(session.allowedBidderTypes).toEqual(['DEALER']);

    const individual = evaluateBidderEligibility(verifiedBidder, session);
    expect(individual.eligible).toBe(false);
    expect(individual.checks.find((c) => c.key === 'bidderType').passed).toBe(false);

    const dealer = evaluateBidderEligibility(
      userWith({ bidderType: 'DEALER', taxCardExpiryDate: futureDateOnly() }),
      session,
    );
    expect(dealer.eligible).toBe(true);
    expect(dealer.checks.find((c) => c.key === 'bidderType').passed).toBe(true);
  });
});

describe('mock bidder API adapter', () => {
  it('fetches mock sessions and applies search/status filters', async () => {
    const all = await fetchAuctionSessions();
    expect(all.data.length).toBe(3);

    const searched = await fetchAuctionSessions({ search: 'Customs' });
    expect(searched.data.length).toBe(1);
    expect(searched.data[0].sessionId).toBe('SES-2026-019');

    const openOnly = await fetchAuctionSessions({ status: 'OPEN' });
    expect(openOnly.data.length).toBe(1);
    expect(openOnly.data.every((s) => s.status === 'OPEN')).toBe(true);
  });

  it('registers for a session and creates a HELD deposit', async () => {
    const result = await registerForSession('SES-2026-019', verifiedBidder);
    expect(result.status).toBe('REGISTERED');

    const deposits = await fetchMyDeposits();
    // The new deposit is appended after the four sample deposits.
    const created = deposits.data[deposits.data.length - 1];
    expect(created).toBeDefined();
    expect(created.sessionId).toBe('SES-2026-019');
    expect(created.status).toBe('HELD');

    const sessions = await fetchAuctionSessions({ search: 'Alexandria' });
    expect(sessions.data[0].registered).toBe(true);
    expect(sessions.data[0].depositStatus).toBe('HELD');
  });

  it('rejects bids below the minimum', async () => {
    await registerForSession('SES-2026-019', verifiedBidder);
    const sessions = await fetchAuctionSessions({ search: 'Alexandria' });
    const listing = sessions.data[0].items[0];
    await expect(
      placeBid('SES-2026-019', listing.listingId, 100, verifiedBidder),
    ).rejects.toThrow();
  });

  it('places a valid bid and updates the mock state', async () => {
    const sessions = await fetchAuctionSessions({ search: 'Ministry of Finance' });
    const listing = sessions.data[0].items.find((i) => i.itemId === 'LOT-401');
    const result = await placeBid(
      'SES-2026-014',
      listing.listingId,
      550000,
      verifiedBidder,
    );
    expect(result.bidAmount).toBe(550000);
    const updated = (await fetchAuctionSessions({ search: 'Ministry of Finance' })).data[0]
      .items.find((i) => i.itemId === 'LOT-401');
    expect(updated.highestBid).toBe(550000);
    expect(updated.bidCount).toBe(8);
  });

  it('returns sample wins, release passes and deposits', async () => {
    const wins = await fetchMyWins();
    expect(wins.data.length).toBeGreaterThanOrEqual(2);
    const passes = await fetchMyReleasePasses();
    expect(passes.data.length).toBe(2);
    const deposits = await fetchMyDeposits();
    expect(deposits.data.length).toBe(4);
    expect(deposits.data.map((d) => d.status)).toEqual(
      expect.arrayContaining(['HELD', 'ELIGIBLE', 'REFUNDED', 'FORFEITED']),
    );
  });

  it('recognizes the initially registered session in participation and bidding', async () => {
    const { fetchSessionParticipation } = await import('./bidder.js');
    const participation = await fetchSessionParticipation('SES-2026-014');
    expect(participation).toMatchObject({ sessionId: 'SES-2026-014', status: 'REGISTERED', refundStatus: 'HELD' });
    expect(await fetchSessionParticipation('SES-2026-019')).toBeNull();
    // Bidding on already-registered session works without re-registering;
    // LOT-401 has 7 existing bids -> 8 after one more.
    const result = await placeBid('SES-2026-014', 'LIST-401', 550000, verifiedBidder);
    expect(result.bidCount).toBe(8);
    const sessions = await fetchAuctionSessions({ search: 'Ministry of Finance' });
    expect(sessions.data[0].items.find((i) => i.itemId === 'LOT-401').bidCount).toBe(8);
  });

  it('rejects silent self-outbid and allows explicitly confirmed self-outbid (LOT-402)', async () => {
    await expect(placeBid('SES-2026-014', 'LIST-402', 680000, verifiedBidder)).rejects.toThrow(/Confirm before raising/);
    await expect(
      placeBid('SES-2026-014', 'LIST-402', 680000, verifiedBidder, { confirmSelfOutbid: true }),
    ).resolves.toMatchObject({ bidAmount: 680000, bidCount: 5 });
  });

  it('rejects paying an already-paid installment and clones returned wins', async () => {
    const { mockBidderApi } = await import('./bidderMock.js');
    const win = (await fetchMyWins()).data.find((w) => w.sellerApproval === 'APPROVED');
    const paymentId = win.installments[0].paymentId;
    await mockBidderApi.payInstallment(paymentId);
    await expect(mockBidderApi.payInstallment(paymentId)).rejects.toThrow(/already been paid/);
    const wins1 = await fetchMyWins();
    wins1.data[0].winningBid = 1;
    const wins2 = await fetchMyWins();
    expect(wins2.data[0].winningBid).not.toBe(1);
  });

  it('resetBidderMock restores initial fixtures', async () => {
    await registerForSession('SES-2026-019', verifiedBidder);
    resetBidderMock();
    const sessions = await fetchAuctionSessions();
    expect(sessions.data.find((s) => s.sessionId === 'SES-2026-019').registered).toBe(false);
    expect(sessions.data.find((s) => s.sessionId === 'SES-2026-014').registered).toBe(true);
    expect(sessions.data.find((s) => s.sessionId === 'SES-2026-014').items[0].bidCount).toBe(7);
    expect((await fetchMyDeposits()).data.length).toBe(4);
  });

  it('simulates payment for an approved win', async () => {
    const { mockBidderApi } = await import('./bidderMock.js');
    const win = (await fetchMyWins()).data.find((w) => w.sellerApproval === 'APPROVED');
    expect(win).toBeDefined();
    const result = await mockBidderApi.payInstallment(win.installments[0].paymentId);
    expect(result.paymentStatus).toBe('PAID');
  });

  it('scopes registrations per user', async () => {
    const otherBidder = userWith({
      userId: '2',
      username: 'other_bidder',
      email: 'other@example.com',
    });
    await registerForSession('SES-2026-019', verifiedBidder);
    const sessions = await fetchAuctionSessions({ search: 'Customs' });
    const listing = sessions.data[0].items.find((i) => i.itemId === 'LOT-512');
    await expect(
      placeBid('SES-2026-019', listing.listingId, 1200000, otherBidder),
    ).rejects.toThrow(/register/);
  });

  it('issues an active release pass when an approved win is paid', async () => {
    const { mockBidderApi } = await import('./bidderMock.js');
    const win = (await fetchMyWins()).data.find((w) => w.sellerApproval === 'APPROVED');
    for (const installment of win.installments) {
      await mockBidderApi.payInstallment(installment.paymentId);
    }
    const passes = await fetchMyReleasePasses();
    expect(
      passes.data.some(
        (pass) => pass.itemTitle === win.itemTitle && pass.status === 'ACTIVE',
      ),
    ).toBe(true);
  });
});

describe('live API adapter (mock disabled)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_BIDDER_MOCK', 'false');
  });

  it('fetches wins, release passes, and deposits from implemented bidder endpoints', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/wins')) return jsonResponse({ data: [], pagination: {} });
      if (String(url).includes('/release-passes')) return jsonResponse({ data: [], pagination: {} });
      return jsonResponse({ items: [], pagination: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect((await fetchMyWins()).data).toEqual([]);
    expect((await fetchMyReleasePasses()).data).toEqual([]);
    expect((await fetchMyDeposits()).data).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(expect.arrayContaining([
      expect.stringContaining('/api/users/me/wins'),
      expect.stringContaining('/api/users/me/release-passes'),
      expect.stringContaining('/api/users/me/participations'),
    ]));
  });

  it('fetches sessions through the shared apiRequest', async () => {
    const rawSession = {
      sessionId: 1,
      startTime: '2026-12-01T00:00:00Z',
      endTime: '2026-12-20T16:00:00Z',
      sessionStatus: 'SCHEDULED',
      depositAmount: 5000,
      sessionType: 'SINGLE_VEHICLES',
      sellerId: 1,
      listings: [],
    };
    const fetchMock = vi.fn(async () => jsonResponse({ data: [rawSession] }));
    vi.stubGlobal('fetch', fetchMock);

    const sessions = await fetchAuctionSessions();
    expect(sessions.data.length).toBe(1);
    expect(sessions.data[0].status).toBe('UPCOMING');
    expect(fetchMock).toHaveBeenCalled();
    const call = fetchMock.mock.calls[0];
    expect(String(call[0])).toContain('/api/sessions');
    expect(call[1].credentials).toBe('include');
  });

  it('registers through POST /api/sessions/:sessionId/register', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    await registerForSession('SES-1', verifiedBidder);
    const call = fetchMock.mock.calls[0];
    expect(String(call[0])).toContain('/api/sessions/SES-1/register');
    expect(call[1].method).toBe('POST');
  });

  it('normalizes participation rows while sessions remain on their own server page', async () => {
    const participation = normalizeParticipation({
      registration: { bidderId: 7, sessionId: 1, registerDate: '2026-12-01', refundStatus: 'HELD' },
      payment: null,
      session: { sessionId: 1, sessionStatus: 'LIVE' },
    });
    expect(participation).toMatchObject({ sessionId: '1', refundStatus: 'HELD', depositStatus: 'HELD' });

    const rawSession = { sessionId: 1, sessionStatus: 'LIVE', depositAmount: 5000, listings: [] };
    const rawSession2 = { sessionId: 2, sessionStatus: 'LIVE', depositAmount: 5000, listings: [] };
    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/api/users/me/participations')) {
        return jsonResponse({
          items: [{
            registration: { bidderId: 7, sessionId: 1, refundStatus: 'HELD' },
            payment: null,
            session: { sessionId: 1, sessionStatus: 'LIVE' },
          }],
          pagination: { page: 1, limit: 100, totalItems: 1 },
        });
      }
      return jsonResponse({ data: [rawSession, rawSession2] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const sessions = await fetchAuctionSessions();
    expect(sessions.data).toHaveLength(2);
    const parts = await fetchMyParticipations();
    expect(parts.items).toHaveLength(1);
  });

  it('places bids through POST /api/listings/:listingId/bids', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    await placeBid('SES-1', '10', 1500, verifiedBidder);
    const call = fetchMock.mock.calls[0];
    expect(String(call[0])).toContain('/api/listings/10/bids');
    expect(call[1].method).toBe('POST');
    expect(JSON.parse(call[1].body)).toEqual({ bidAmount: 1500 });
  });

  it('requests one explicit session and participation page and never sends search to /api/sessions', async () => {
    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/api/users/me/participations')) {
        if (u.includes('page=2')) {
          return jsonResponse({
            items: [{ registration: { bidderId: 7, sessionId: 2 } }],
            pagination: { hasNextPage: false },
          });
        }
        return jsonResponse({
          items: [{ registration: { bidderId: 7, sessionId: 1 } }],
          pagination: { hasNextPage: true },
        });
      }
      return jsonResponse({
        data: [{ sessionId: 1, sessionStatus: 'LIVE', listings: [] }],
        pagination: { hasNextPage: true },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const sessions = await fetchAuctionSessions({ page: 1, limit: 20 });
    expect(sessions.data.map((s) => s.sessionId)).toEqual(['1']);

    const parts = await fetchMyParticipations();
    expect(parts.items.map((p) => p.sessionId)).toEqual(['1']);

    const sessionUrls = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((u) => u.includes('/api/sessions'));
    expect(sessionUrls.length).toBe(1);
    expect(sessionUrls.every((u) => !u.includes('search='))).toBe(true);
    expect(sessionUrls.some((u) => u.includes('page=1'))).toBe(true);
  });
});
