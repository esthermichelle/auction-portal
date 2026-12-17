import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSellerLot,
  createSellerSession,
  fetchListingReleasePass,
  isLotCompatibleWithSession,
  issueListingReleasePass,
  normalizeLot,
  normalizeSession,
  submitSellerSession,
  validateListingPricing,
  validateLotForm,
  validateMoneyString,
} from './seller.js';
import { resetSellerMock as resetState } from './sellerMock.js';

describe('seller API helpers', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_SELLER_MOCK', 'true');
    resetState();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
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
      { description: 'A', chassisNumber: 'DUP' }, { description: 'B', chassisNumber: 'dup' },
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
});
