import { apiRequest } from './client.js';

export function fetchListingBidHistory(
  listingId,
  { page = 1, limit = 20, signal } = {},
) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  return apiRequest(
    `/api/listings/${encodeURIComponent(listingId)}/bids?${query}`,
    { signal, cache: 'no-store' },
  );
}

export function fetchListingPass(listingId, { signal } = {}) {
  return apiRequest(
    `/api/listings/${encodeURIComponent(listingId)}/release-pass`,
    { signal },
  );
}

export function normalizePassCode(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

export function validPassCode(value) {
  return /^RP-[0-9A-F]{12}$/.test(normalizePassCode(value));
}

export function verifyPassCode(code, { signal } = {}) {
  const normalized = normalizePassCode(code);
  if (!validPassCode(normalized))
    throw new Error(
      'Enter a release pass code in the format RP-XXXXXXXXXXXX (12 hexadecimal characters).',
    );
  return apiRequest(
    `/api/release-passes/verify/${encodeURIComponent(normalized)}`,
    { signal, cache: 'no-store' },
  );
}
