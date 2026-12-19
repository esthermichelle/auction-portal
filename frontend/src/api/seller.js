import { apiRequest, getErrorMessage } from './client.js';

export function isSellerMockMode() {
  return Boolean(import.meta.env?.DEV) && import.meta.env.VITE_SELLER_MOCK === 'true';
}

export const SELLER_DEMO_MODE_BANNER =
  'DEMO MODE — Lots, sessions, winner approvals and release passes are simulated. No real records are modified.';

async function loadMockApi() {
  if (!import.meta.env?.DEV) throw new Error('Seller mock mode is disabled in production builds.');
  return import(/* @vite-ignore */ './sellerMock.js');
}

export const LOT_TYPES = ['SINGLE', 'BULK', 'SCRAP'];
export const LOT_STATUSES = ['AVAILABLE', 'LISTED', 'SOLD'];
export const ITEM_TYPES = ['CAR', 'SCRAP'];
export const SESSION_TYPES = ['SINGLE_VEHICLES', 'BULK_AND_SCRAP'];
export const SESSION_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'LIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED'];
export const RELEASE_PASS_CODE_REGEX = /^RP-[0-9A-F]{12}$/;
const MONEY = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const WEIGHT = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/;

export const ENDPOINTS = {
  storageSites: '/api/storage-sites', governmentBodies: '/api/government-bodies', lots: '/api/lots',
  lotById: (id) => `/api/lots/${encodeURIComponent(id)}`,
  lotItems: (id) => `/api/lots/${encodeURIComponent(id)}/items`,
  itemById: (id) => `/api/items/${encodeURIComponent(id)}`,
  manageSessions: '/api/sessions/manage', manageSessionById: (id) => `/api/sessions/manage/${encodeURIComponent(id)}`,
  sessions: '/api/sessions', sessionById: (id) => `/api/sessions/${encodeURIComponent(id)}`,
  sessionListings: (id) => `/api/sessions/${encodeURIComponent(id)}/listings`,
  sessionListingById: (id, listing) => `/api/sessions/${encodeURIComponent(id)}/listings/${encodeURIComponent(listing)}`,
  submitSession: (id) => `/api/sessions/${encodeURIComponent(id)}/submit`,
  listingById: (id) => `/api/listings/${encodeURIComponent(id)}`,
  approveWinner: (id) => `/api/listings/${encodeURIComponent(id)}/approve-winner`,
  rejectWinner: (id) => `/api/listings/${encodeURIComponent(id)}/reject-winner`,
  listingReleasePass: (id) => `/api/listings/${encodeURIComponent(id)}/release-pass`,
  verifyReleasePass: (code) => `/api/release-passes/verify/${encodeURIComponent(code)}`,
};

export function parseUtcDate(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
  }
  const date = new Date(str);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(raw) {
  const date = parseUtcDate(raw);
  return date ? new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(date) : '—';
}
export function formatStatusLabel(status) {
  return String(status || 'UNKNOWN').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
export function toDatetimeLocalValue(raw) {
  const date = parseUtcDate(raw);
  if (!date) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function fromDatetimeLocalValue(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
export { getErrorMessage };
export function isLotCompatibleWithSession(lotType, sessionType) {
  return sessionType === 'SINGLE_VEHICLES' ? lotType === 'SINGLE' : sessionType === 'BULK_AND_SCRAP' && ['BULK', 'SCRAP'].includes(lotType);
}
export function validateMoneyString(value) {
  const valueString = String(value ?? '').trim();
  return MONEY.test(valueString) && /[1-9]/.test(valueString);
}
export function validateLotForm(values) {
  const errors = {};
  if (!LOT_TYPES.includes(values.lotType)) errors.lotType = 'Select a valid lot type.';
  if (!String(values.yardId || '').trim()) errors.yardId = 'Storage yard is required.';
  const items = Array.isArray(values.items) ? values.items : [];
  if (values.lotType === 'SINGLE' && items.length !== 1) errors.items = 'SINGLE lots must contain exactly 1 car item.';
  if (values.lotType === 'BULK' && items.length < 2) errors.items = 'BULK lots must contain at least 2 car items.';
  if (values.lotType === 'SCRAP' && items.length < 1) errors.items = 'SCRAP lots must contain at least 1 scrap item.';
  const chassisNumbers = new Set();
  items.forEach((item, index) => {
    if (!String(item.description || '').trim()) errors[`items.${index}.description`] = 'Description is required.';
    if (item.photoUrl && !/^https:\/\/\S+$/i.test(String(item.photoUrl).trim())) errors[`items.${index}.photoUrl`] = 'Photo URL must be a valid https:// URL.';
    if (values.lotType === 'SCRAP') {
      if (!String(item.materialType || '').trim()) errors[`items.${index}.materialType`] = 'Material type is required.';
      const weight = String(item.estimatedWeight ?? '').trim();
      if (!WEIGHT.test(weight) || !/[1-9]/.test(weight)) errors[`items.${index}.estimatedWeight`] = 'Estimated weight must be positive with at most 2 decimals.';
    } else {
      const chassis = String(item.chassisNumber || '').trim();
      if (!chassis) errors[`items.${index}.chassisNumber`] = 'Chassis number is required.';
      else if (chassisNumbers.has(chassis.toLowerCase())) errors[`items.${index}.chassisNumber`] = 'Duplicate chassis number within the same lot.';
      chassisNumbers.add(chassis.toLowerCase());
      if (item.engineCc !== '' && item.engineCc != null && (!Number.isInteger(Number(item.engineCc)) || Number(item.engineCc) <= 0)) errors[`items.${index}.engineCc`] = 'Engine CC must be a positive integer.';
    }
  });
  return errors;
}
export function validateItemForm(values, isScrap) {
  const errors = {};
  if (!String(values.description || '').trim()) errors.description = 'Description is required.';
  if (values.photoUrl && !/^https:\/\/\S+$/i.test(String(values.photoUrl).trim())) {
    errors.photoUrl = 'Photo URL must be a valid https:// URL.';
  }
  if (isScrap) {
    if (!String(values.materialType || '').trim()) errors.materialType = 'Material type is required.';
    const weight = String(values.estimatedWeight ?? '').trim();
    if (!WEIGHT.test(weight) || !/[1-9]/.test(weight)) {
      errors.estimatedWeight = 'Estimated weight must be positive with at most 2 decimals.';
    }
  } else {
    if (!String(values.chassisNumber || '').trim()) errors.chassisNumber = 'Chassis number is required.';
    const engine = String(values.engineCc ?? '').trim();
    if (engine && (!Number.isInteger(Number(engine)) || Number(engine) <= 0)) {
      errors.engineCc = 'Engine CC must be a positive integer.';
    }
  }
  return errors;
}
export function validateSessionForm(values) {
  const errors = {};
  if (!SESSION_TYPES.includes(values.sessionType)) errors.sessionType = 'Select a valid session type.';
  if (!validateMoneyString(values.depositAmount)) errors.depositAmount = 'Deposit amount must be positive (up to 2 decimals).';
  const start = fromDatetimeLocalValue(values.startTime); const end = fromDatetimeLocalValue(values.endTime);
  if (!start) errors.startTime = 'Valid start date and time are required.';
  else if (new Date(start) <= Date.now()) errors.startTime = 'Start time must be in the future.';
  if (!end) errors.endTime = 'Valid end date and time are required.';
  else if (start && new Date(end) <= new Date(start)) errors.endTime = 'End time must be after start time.';
  return errors;
}
export function validateListingPricing(values, deposit) {
  const errors = {};
  if (!validateMoneyString(values.startingPrice)) errors.startingPrice = 'Starting price must be positive (up to 2 decimals).';
  else if (deposit !== undefined && Number(values.startingPrice) <= Number(deposit)) errors.startingPrice = 'Starting price must exceed the session deposit amount.';
  if (!validateMoneyString(values.minBidIncrement)) errors.minBidIncrement = 'Minimum bid increment must be positive (up to 2 decimals).';
  return errors;
}

const num = (v) => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
export function normalizeLot(raw) {
  if (!raw) return null;
  return { ...raw, lotId: String(raw.lotId), lotType: String(raw.lotType || 'SINGLE').toUpperCase(), lotStatus: String(raw.lotStatus || 'AVAILABLE').toUpperCase(), storageSite: raw.storageSite ? { ...raw.storageSite, yardId: String(raw.storageSite.yardId) } : null, items: (raw.items || []).map((item) => ({ ...item, itemId: String(item.itemId), lotId: String(item.lotId ?? raw.lotId), itemType: String(item.itemType || 'CAR').toUpperCase(), itemStatus: String(item.itemStatus || 'IN_YARD').toUpperCase(), yardId: item.yardId ? String(item.yardId) : null, bodyId: item.bodyId ? String(item.bodyId) : null })) };
}
export function normalizeSession(raw) {
  if (!raw) return null;
  return { ...raw, sessionId: String(raw.sessionId), sessionStatus: String(raw.sessionStatus || 'DRAFT').toUpperCase(), depositAmount: num(raw.depositAmount) ?? 0, sessionType: String(raw.sessionType || 'SINGLE_VEHICLES').toUpperCase(), listings: (raw.listings || []).map((l) => ({ ...l, listingId: String(l.listingId), sessionId: String(l.sessionId ?? raw.sessionId), lotId: String(l.lotId), lotType: String(l.lotType || '').toUpperCase(), startingPrice: num(l.startingPrice) ?? 0, minBidIncrement: num(l.minBidIncrement) ?? 0, listingStatus: String(l.listingStatus || 'SCHEDULED').toUpperCase(), winningPrice: num(l.winningPrice), approvalStatus: l.approvalStatus ? String(l.approvalStatus).toUpperCase() : null, winnerBidderId: l.winnerBidderId ? String(l.winnerBidderId) : null })) };
}
export function normalizeReleasePass(raw) {
  if (!raw) return null;
  const p = raw.releasePass ?? raw;
  return { ...p, releasePassId: String(p.releasePassId), releasePassCode: String(p.releasePassCode), releaseStatus: String(p.releaseStatus || 'ISSUED').toUpperCase(), listingId: String(p.listingId), winningPrice: num(p.winningPrice), lot: p.lot ? normalizeLot(p.lot) : null };
}

async function pages(path, base = {}, signal) {
  const result = []; let page = 1; let totalPages = 1;
  while (page <= totalPages && page <= 20) {
    const params = new URLSearchParams({ ...base, page: String(page), limit: '50' });
    const response = await apiRequest(`${path}?${params}`, { signal });
    result.push(...(Array.isArray(response) ? response : response?.data || []));
    totalPages = Number(response?.pagination?.totalPages || 1); page += 1;
  }
  return result;
}
const mockCall = async (name, ...args) => (await loadMockApi())[name](...args);
export async function fetchStorageSites({ signal } = {}) { return isSellerMockMode() ? mockCall('fetchStorageSites') : pages(ENDPOINTS.storageSites, {}, signal); }
export async function fetchGovernmentBodies() { return isSellerMockMode() ? mockCall('fetchGovernmentBodies') : pages(ENDPOINTS.governmentBodies); }
export async function fetchSellerLots({ lotType = 'ALL', lotStatus = 'ALL', yardId = '', search = '', signal } = {}) {
  if (isSellerMockMode()) return (await mockCall('fetchSellerLots', { lotType, lotStatus, yardId, search })).map(normalizeLot);
  const params = {}; if (lotType !== 'ALL') params.lotType = lotType; if (lotStatus !== 'ALL') params.lotStatus = lotStatus; if (yardId) params.yardId = yardId;
  const rows = (await pages(ENDPOINTS.lots, params, signal)).map(normalizeLot); const q = search.trim().toLowerCase();
  return q ? rows.filter((l) => [l.lotId, l.lotType, l.storageSite?.yardName, ...l.items.flatMap((i) => [i.description, i.chassisNumber, i.materialType])].some((v) => String(v || '').toLowerCase().includes(q))) : rows;
}
export async function createSellerLot(payload) { return normalizeLot(isSellerMockMode() ? await mockCall('createSellerLot', payload) : await apiRequest(ENDPOINTS.lots, { method: 'POST', body: payload })); }
export async function updateSellerLotYard(id, yardId) { return normalizeLot(isSellerMockMode() ? await mockCall('updateSellerLotYard', id, yardId) : await apiRequest(ENDPOINTS.lotById(id), { method: 'PATCH', body: { yardId } })); }
export async function deleteSellerLot(id) { return isSellerMockMode() ? mockCall('deleteSellerLot', id) : apiRequest(ENDPOINTS.lotById(id), { method: 'DELETE' }); }
export async function addItemToSellerLot(id, payload) { return isSellerMockMode() ? mockCall('addItemToSellerLot', id, payload) : apiRequest(ENDPOINTS.lotItems(id), { method: 'POST', body: payload }); }
export async function updateSellerItem(id, payload) { return isSellerMockMode() ? mockCall('updateSellerItem', id, payload) : apiRequest(ENDPOINTS.itemById(id), { method: 'PATCH', body: payload }); }
export async function deleteSellerItem(id) { return isSellerMockMode() ? mockCall('deleteSellerItem', id) : apiRequest(ENDPOINTS.itemById(id), { method: 'DELETE' }); }
export async function fetchManagedSessions({ status = 'ALL', search = '', signal } = {}) {
  if (isSellerMockMode()) return (await mockCall('fetchManagedSessions', { status, search })).map(normalizeSession);
  const summaries = await pages(ENDPOINTS.manageSessions, {}, signal);
  const draftDetails = await Promise.all(summaries
    .filter((summary) => summary.sessionStatus === 'DRAFT')
    .map(async (summary) => [
      String(summary.sessionId),
      await apiRequest(ENDPOINTS.manageSessionById(summary.sessionId), { signal }),
    ]));
  const detailById = new Map(draftDetails);
  const rows = summaries.map((summary) => normalizeSession(
    detailById.get(String(summary.sessionId)) ?? summary,
  ));
  const q = search.trim().toLowerCase(); return rows.filter((s) => (status === 'ALL' || s.sessionStatus === status) && (!q || [s.sessionId, s.sessionType, s.sessionStatus, ...s.listings.map((l) => l.lotId)].some((x) => String(x).toLowerCase().includes(q))));
}
export async function createSellerSession(body) { return normalizeSession(isSellerMockMode() ? await mockCall('createSellerSession', body) : await apiRequest(ENDPOINTS.sessions, { method: 'POST', body })); }
export async function updateSellerSession(id, body) { return normalizeSession(isSellerMockMode() ? await mockCall('updateSellerSession', id, body) : await apiRequest(ENDPOINTS.sessionById(id), { method: 'PATCH', body })); }
export async function deleteSellerSession(id) { return isSellerMockMode() ? mockCall('deleteSellerSession', id) : apiRequest(ENDPOINTS.sessionById(id), { method: 'DELETE' }); }
export async function submitSellerSession(id) { return normalizeSession(isSellerMockMode() ? await mockCall('submitSellerSession', id) : await apiRequest(ENDPOINTS.submitSession(id), { method: 'POST' })); }
export async function attachLotToSession(id, body) { return isSellerMockMode() ? mockCall('attachLotToSession', id, body) : apiRequest(ENDPOINTS.sessionListings(id), { method: 'POST', body }); }
export async function updateDraftListing(id, listing, body) { return isSellerMockMode() ? mockCall('updateDraftListing', id, listing, body) : apiRequest(ENDPOINTS.sessionListingById(id, listing), { method: 'PATCH', body }); }
export async function removeLotFromSession(id, listing) { return isSellerMockMode() ? mockCall('removeLotFromSession', id, listing) : apiRequest(ENDPOINTS.sessionListingById(id, listing), { method: 'DELETE' }); }
export async function approveListingWinner(id) { return isSellerMockMode() ? mockCall('approveListingWinner', id) : apiRequest(ENDPOINTS.approveWinner(id), { method: 'POST' }); }
export async function rejectListingWinner(id) { return isSellerMockMode() ? mockCall('rejectListingWinner', id) : apiRequest(ENDPOINTS.rejectWinner(id), { method: 'POST' }); }
export async function fetchListingReleasePass(id) {
  if (isSellerMockMode()) { const result = await mockCall('fetchListingReleasePass', id); return result ? normalizeReleasePass(result) : null; }
  try { return normalizeReleasePass(await apiRequest(ENDPOINTS.listingReleasePass(id))); } catch (error) { if (error?.status === 404) return null; throw error; }
}
export async function loadListingReleasePass(id) {
  try {
    const pass = await fetchListingReleasePass(id);
    return pass ? { status: 'loaded', pass } : { status: 'missing' };
  } catch (error) {
    if (error?.status === 404) return { status: 'missing' };
    return {
      status: 'error',
      message: getErrorMessage(error, 'Could not verify release pass status.'),
    };
  }
}
export async function issueListingReleasePass(id) { return normalizeReleasePass(isSellerMockMode() ? await mockCall('issueListingReleasePass', id) : await apiRequest(ENDPOINTS.listingReleasePass(id), { method: 'POST' })); }
export async function verifyReleasePassCode(code) {
  const normalized = String(code || '').trim().toUpperCase(); if (!RELEASE_PASS_CODE_REGEX.test(normalized)) throw new Error('Release pass code must match format RP-XXXXXXXXXXXX.');
  return normalizeReleasePass(isSellerMockMode() ? await mockCall('verifyReleasePassCode', normalized) : await apiRequest(ENDPOINTS.verifyReleasePass(normalized)));
}
