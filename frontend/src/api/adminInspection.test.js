import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client.js';
import {
  fetchListingBidHistory,
  fetchListingPass,
  verifyPassCode,
  validPassCode,
} from './adminInspection.js';
vi.mock('./client.js', () => ({ apiRequest: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
it('requests the paginated history with a cancellation signal', () => {
  const signal = new AbortController().signal;
  fetchListingBidHistory('5/6', { page: 2, limit: 10, signal });
  expect(apiRequest).toHaveBeenCalledWith(
    '/api/listings/5%2F6/bids?page=2&limit=10',
    { signal, cache: 'no-store' },
  );
});
it('requests an issued pass', () => {
  fetchListingPass('9');
  expect(apiRequest).toHaveBeenCalledWith('/api/listings/9/release-pass', {
    signal: undefined,
  });
});
it('normalizes a verification code', () => {
  verifyPassCode('  rp-a1b2c3d4e5f6 ');
  expect(apiRequest).toHaveBeenCalledWith(
    '/api/release-passes/verify/RP-A1B2C3D4E5F6',
    { signal: undefined, cache: 'no-store' },
  );
});
it('rejects invalid codes before sending a request', () => {
  expect(validPassCode('RP-123')).toBe(false);
  expect(() => verifyPassCode('RP-123')).toThrow();
  expect(apiRequest).not.toHaveBeenCalled();
});
