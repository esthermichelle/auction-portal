import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as storageSitesRepository from './storage-sites.repository.js';

export async function listStorageSites({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
} = {}) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } = await storageSitesRepository.findStorageSites({
    limit,
    offset,
  });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getStorageSiteById(yardId) {
  const site = await storageSitesRepository.findStorageSiteById(yardId);
  if (!site) {
    throw new AppError(404, 'Storage site not found');
  }

  return site;
}

export async function createStorageSite(data) {
  return storageSitesRepository.insertStorageSite(data);
}

export async function updateStorageSite(yardId, patch) {
  const updated = await storageSitesRepository.updateStorageSite(yardId, patch);
  if (!updated) {
    throw new AppError(404, 'Storage site not found');
  }

  return updated;
}

export async function deleteStorageSite(yardId) {
  // Single-statement DELETE locks the row atomically and relies on the item FK
  // (23503) to reject referenced yards without a TOCTOU race.
  let deleted;
  try {
    deleted = await storageSitesRepository.deleteStorageSite(yardId);
  } catch (err) {
    if (err?.code === '23503') {
      throw new AppError(
        409,
        'Storage site cannot be deleted because it is referenced by existing items',
      );
    }
    throw err;
  }

  if (!deleted) {
    throw new AppError(404, 'Storage site not found');
  }
}
