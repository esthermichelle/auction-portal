import { apiRequest, buildQueryString, normalizePagination } from './client.js';

const NON_LIVE_LISTING_STATES = new Set([
  'PENDING_APPROVAL',
  'AWAITING_DOWN_PAYMENT',
  'AWAITING_FINAL_PAYMENT',
  'PAID',
  'UNSOLD',
  'REJECTED',
  'DEFAULTED',
  'CANCELLED',
]);

export function shouldPollPublicListing(session, listing, nowMs = Date.now()) {
  const sessionStatus = String(session?.sessionStatus ?? session?.status ?? '').toUpperCase();
  const listingStatus = String(listing?.listingStatus ?? listing?.status ?? '').toUpperCase();
  const endTime = session?.endTime ? Date.parse(session.endTime) : NaN;

  return sessionStatus === 'LIVE' &&
    listingStatus === 'LIVE' &&
    !NON_LIVE_LISTING_STATES.has(listingStatus) &&
    (!Number.isFinite(endTime) || nowMs <= endTime);
}

export async function fetchPublicSessions({ page = 1, limit = 12, signal } = {}) {
  const response = await apiRequest(`/api/sessions${buildQueryString({ page, limit })}`, { signal });
  const data = Array.isArray(response?.data) ? response.data : [];
  return { data, pagination: normalizePagination(response?.pagination, page, limit, data.length) };
}

export async function fetchPublicSessionById(sessionId, { signal } = {}) {
  return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}`, { signal });
}

export async function fetchPublicListingById(listingId, { signal } = {}) {
  return apiRequest(`/api/listings/${encodeURIComponent(listingId)}`, { signal });
}

export async function fetchListingBidHistory(listingId, { page = 1, limit = 20, signal } = {}) {
  const response = await apiRequest(
    `/api/listings/${encodeURIComponent(listingId)}/bids${buildQueryString({ page, limit })}`,
    { signal },
  );
  const data = Array.isArray(response?.bids) ? response.bids : [];
  return {
    data,
    summary: {
      highestBidAmount: response?.highestBidAmount ?? null,
      minimumNextBid: response?.minimumNextBid ?? null,
      bidCount: response?.pagination?.totalItems ?? response?.totalItems ?? data.length,
      listingStatus: response?.listingStatus ?? null,
      sessionStatus: response?.sessionStatus ?? null,
      endTime: response?.endTime ?? null,
    },
    pagination: normalizePagination(response?.pagination, page, limit, data.length),
  };
}

