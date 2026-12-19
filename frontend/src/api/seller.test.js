import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSellerLot,
  createSellerSession,
  fetchListingReleasePass,
  fetchManagedSessions,
  isLotCompatibleWithSession,
  issueListingReleasePass,
  loadListingReleasePass,
  normalizeLot,
  normalizeSession,
  submitSellerSession,
  validateListingPricing,
  validateLotForm,
  validateMoneyString,
} from './seller.js';
import { resetSellerMock as resetState } from './sellerMock.js';
import { apiRequest } from './client.js';

vi.mock('./client.js', () => ({
  apiRequest: vi.fn(),
  getErrorMessage: (error, fallback) => {
    const details = error?.details ?? error?.errors;
    if (Array.isArray(details)) return details.map((detail) => detail.message).filter(Boolean).join('; ');
    return error?.message || fallback;
  },
}));

describe('seller API helpers', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_SELLER_MOCK', 'true');
    resetState();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('validates positive decimal money and listing price over deposit', () => {
    expect(validateMoneyString('0')).toBe(false);
    expect(validateMoneyString('100.25')).toBe(true);
    expect(validateListingPricing({ startingPrice: '100', minBidIncrement: '5' }, '100')).toHaveProperty('startingPrice');
  });

  it('validates lot item counts and duplicate chassis numbers', () => {
    const errors = validateLotForm({
      lotType: 'BULK',
      yardId: '1',
      items: [
        { description: 'Car 1', chassisNumber: 'ABC123' },
        { description: 'Car 2', chassisNumber: 'abc123' },
      ],
    });
    expect(errors['items.1.chassisNumber']).toMatch(/Duplicate/);
    expect(validateLotForm({ lotType: 'SINGLE', yardId: '1', items: [] })).toHaveProperty('items');
  });

  it('normalizes backend lot and session shapes', () => {
    expect(normalizeLot({ lotId: 3, items: [] }).lotId).toBe('3');
    expect(normalizeSession({ sessionId: 4, listings: [] }).sessionId).toBe('4');
    expect(isLotCompatibleWithSession('SCRAP', 'BULK_AND_SCRAP')).toBe(true);
    expect(isLotCompatibleWithSession('BULK', 'SINGLE_VEHICLES')).toBe(false);
  });

  it('creates lots and rejects duplicate chassis numbers', async () => {
    const lot = await createSellerLot({
      lotType: 'SINGLE', yardId: '1',
      items: [{ itemType: 'CAR', description: 'Test car', chassisNumber: 'UNIQUE-1' }],
    });
    expect(lot.lotStatus).toBe('AVAILABLE');
    await expect(createSellerLot({ lotType: 'BULK', yardId: '1', items: [
      { itemType: 'CAR', description: 'A', chassisNumber: 'DUP' }, { itemType: 'CAR', description: 'B', chassisNumber: 'dup' },
    ] })).rejects.toThrow(/unique/);
  });

  it('requires a listing before submitting a draft session', async () => {
    const draft = await createSellerSession({
      startTime: new Date(Date.now() + 86400000).toISOString(),
      endTime: new Date(Date.now() + 172800000).toISOString(),
      depositAmount: '100', sessionType: 'SINGLE_VEHICLES',
    });
    await expect(submitSellerSession(draft.sessionId)).rejects.toThrow(/at least one listing/);
  });

  it('issues one release pass for a paid listing', async () => {
    const pass = await issueListingReleasePass('304');
    expect(pass.releasePassCode).toMatch(/^RP-[0-9A-F]{12}$/);
    expect(await fetchListingReleasePass('304')).toEqual(pass);
    await expect(issueListingReleasePass('304')).rejects.toThrow(/already issued/);
  });

  it('sends backend-compliant lot payloads in live mode', async () => {
    vi.stubEnv('VITE_SELLER_MOCK', '');
    apiRequest.mockResolvedValue({ lotId: 55, lotType: 'SINGLE', items: [] });
    const payload = {
      lotType: 'SINGLE',
      yardId: '1',
      items: [{
        itemType: 'CAR', description: ' Vehicle ', photoUrl: null, bodyId: null,
        chassisNumber: 'CHASSIS-55', engineCc: 1600, condition: null,
      }],
    };
    await createSellerLot(payload);
    expect(apiRequest).toHaveBeenCalledWith('/api/lots', { method: 'POST', body: payload });
    expect(apiRequest.mock.calls[0][1].body.items[0]).toMatchObject({
      itemType: 'CAR', engineCc: 1600, photoUrl: null, bodyId: null, condition: null,
    });
  });

  it('treats missing release passes as null and rethrows other lookup errors', async () => {
    vi.stubEnv('VITE_SELLER_MOCK', '');
    apiRequest.mockRejectedValueOnce(Object.assign(new Error('Missing'), { status: 404 }));
    await expect(fetchListingReleasePass('999')).resolves.toBeNull();
    const failure = Object.assign(new Error('Unavailable'), { status: 503 });
    apiRequest.mockRejectedValueOnce(failure);
    await expect(fetchListingReleasePass('999')).rejects.toBe(failure);
  });

  it('classifies release pass lookup as loaded, confirmed missing, or error', async () => {
    vi.stubEnv('VITE_SELLER_MOCK', '');
    apiRequest.mockResolvedValueOnce({ releasePass: { releasePassId: 1, releasePassCode: 'RP-000000000001', listingId: 10 } });
    await expect(loadListingReleasePass('10')).resolves.toMatchObject({ status: 'loaded', pass: { listingId: '10' } });

    apiRequest.mockRejectedValueOnce(Object.assign(new Error('Missing'), { status: 404 }));
    await expect(loadListingReleasePass('11')).resolves.toEqual({ status: 'missing' });

    apiRequest.mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }));
    await expect(loadListingReleasePass('12')).resolves.toEqual({ status: 'error', message: 'Unavailable' });
  });

  it('loads detail records only for DRAFT sessions and retains their return reason and listings', async () => {
    vi.stubEnv('VITE_SELLER_MOCK', '');
    apiRequest.mockResolvedValueOnce({
      data: [
        { sessionId: 'D-1', sessionStatus: 'DRAFT', sessionType: 'SINGLE_VEHICLES', listings: [{ listingId: '1', lotId: '10' }] },
        { sessionId: 'L-1', sessionStatus: 'LIVE', sessionType: 'SINGLE_VEHICLES', listings: [{ listingId: '2', lotId: '20' }] },
      ],
      pagination: { page: 1, limit: 50, totalPages: 1 },
    });
    apiRequest.mockResolvedValueOnce({
      sessionId: 'D-1',
      sessionStatus: 'DRAFT',
      sessionType: 'SINGLE_VEHICLES',
      returnReason: 'Correct the schedule',
      listings: [{ listingId: '1', lotId: '10' }],
    });

    const rows = await fetchManagedSessions();
    expect(apiRequest).toHaveBeenCalledTimes(2);
    expect(apiRequest.mock.calls[1][0]).toBe('/api/sessions/manage/D-1');
    expect(rows.find((row) => row.sessionId === 'D-1')).toMatchObject({ returnReason: 'Correct the schedule', listings: [{ listingId: '1' }] });
    expect(rows.find((row) => row.sessionId === 'L-1').listings).toHaveLength(1);
  });

  it('uses the shared error formatter and preserves backend validation details', async () => {
    const validation = { details: [{ message: 'Yard name is required.' }, { message: 'Location is required.' }] };
    const { getErrorMessage } = await import('./seller.js');
    expect(getErrorMessage(validation)).toBe('Yard name is required.; Location is required.');
  });

  it('enforces mock item and listing invariants', async () => {
    await expect(createSellerLot({
      lotType: 'SINGLE', yardId: '1',
      items: [{ itemType: 'CAR', description: 'Duplicate', chassisNumber: 'jtdbr32e202010001' }],
    })).rejects.toThrow(/unique across all lots/i);
    await expect((await import('./sellerMock.js')).addItemToSellerLot('101', {
      itemType: 'CAR', description: 'Extra', chassisNumber: 'NEW-CHASSIS',
    })).rejects.toThrow(/SINGLE lots/);
    await expect((await import('./sellerMock.js')).deleteSellerItem('1001'))
      .rejects.toThrow(/cannot contain fewer than/);
    await expect((await import('./sellerMock.js')).deleteSellerItem('1002'))
      .rejects.toThrow(/cannot contain fewer than/);
    await expect((await import('./sellerMock.js')).deleteSellerItem('1004'))
      .rejects.toThrow(/cannot contain fewer than/);
    await expect((await import('./sellerMock.js')).updateSellerItem('1001', {
      chassisNumber: 'KMHD841CBJU000102',
    })).rejects.toThrow(/unique across all lots/i);
    await expect((await import('./sellerMock.js')).updateDraftListing('201', '301', {
      startingPrice: '5000',
    })).rejects.toThrow(/exceed the session deposit/);
  });
});
