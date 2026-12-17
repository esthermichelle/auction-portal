import { apiRequest } from './client.js';

const paths = { sites: '/api/storage-sites', bodies: '/api/government-bodies' };
function pathFor(kind, id) {
  if (!Object.hasOwn(paths, kind))
    throw new Error('Unknown reference data type.');
  return id === undefined
    ? paths[kind]
    : `${paths[kind]}/${encodeURIComponent(id)}`;
}
export function fetchReferenceRecords(
  kind,
  { page = 1, limit = 20, signal } = {},
) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  return apiRequest(`${pathFor(kind)}?${query}`, { signal });
}
export function fetchReferenceRecord(kind, id, { signal } = {}) {
  return apiRequest(pathFor(kind, id), { signal });
}
export function createReferenceRecord(kind, payload) {
  return apiRequest(pathFor(kind), { method: 'POST', body: payload });
}
export function updateReferenceRecord(kind, id, payload) {
  return apiRequest(pathFor(kind, id), { method: 'PATCH', body: payload });
}
export function deleteReferenceRecord(kind, id) {
  return apiRequest(pathFor(kind, id), { method: 'DELETE' });
}
