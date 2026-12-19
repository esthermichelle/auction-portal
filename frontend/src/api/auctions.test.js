import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchListingBidHistory, fetchPublicSessions, shouldPollPublicListing } from './auctions.js';

describe('public auction API contracts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requests sessions with only page and limit and normalizes the server page', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: [{ sessionId: '8' }], pagination: { page: 2, limit: 12, totalItems: 25, totalPages: 3 } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await fetchPublicSessions({ page: 2, limit: 12 });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/sessions?page=2&limit=12');
    expect(result.data).toHaveLength(1);
    expect(result.pagination).toMatchObject({ page: 2, totalPages: 3, hasNextPage: true });
  });

  it('returns only anonymous bid history fields and pagination metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        bids: [{ bidId: '1', bidAmount: '1200.00', bidTimestamp: '2026-12-18T12:00:00.000Z' }],
        totalItems: 7,
        highestBidAmount: '1200.00',
        minimumNextBid: '1300.00',
        pagination: { page: 1, limit: 20, totalItems: 7, totalPages: 1 },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await fetchListingBidHistory('55');

    expect(result.data[0]).not.toHaveProperty('bidderId');
    expect(result.data[0]).not.toHaveProperty('username');
    expect(result.data[0].bidAmount).toBe('1200.00');
    expect(result.summary.bidCount).toBe(7);
  });
});

describe('shouldPollPublicListing', () => {
  const liveSession = { sessionStatus: 'LIVE', endTime: '2026-12-18T13:00:00.000Z' };

  it('polls only while this session and listing are live and the session has not ended', () => {
    expect(shouldPollPublicListing(liveSession, { listingStatus: 'LIVE' }, Date.parse('2026-12-18T12:00:00.000Z'))).toBe(true);
    expect(shouldPollPublicListing({ ...liveSession, sessionStatus: 'SUSPENDED' }, { listingStatus: 'LIVE' })).toBe(false);
    expect(shouldPollPublicListing(liveSession, { listingStatus: 'AWAITING_DOWN_PAYMENT' })).toBe(false);
    expect(shouldPollPublicListing({ ...liveSession, endTime: '2026-12-18T11:00:00.000Z' }, { listingStatus: 'LIVE' }, Date.parse('2026-12-18T12:00:00.000Z'))).toBe(false);
  });
});
