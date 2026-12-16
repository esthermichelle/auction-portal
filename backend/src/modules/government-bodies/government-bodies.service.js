import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as governmentBodiesRepository from './government-bodies.repository.js';

export async function listGovernmentBodies({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
} = {}) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } =
    await governmentBodiesRepository.findGovernmentBodies({ limit, offset });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getGovernmentBodyById(bodyId) {
  const body = await governmentBodiesRepository.findGovernmentBodyById(bodyId);
  if (!body) {
    throw new AppError(404, 'Government body not found');
  }

  return body;
}

export async function createGovernmentBody(data) {
  return governmentBodiesRepository.insertGovernmentBody(data);
}

export async function updateGovernmentBody(bodyId, patch) {
  const updated = await governmentBodiesRepository.updateGovernmentBody(
    bodyId,
    patch,
  );
  if (!updated) {
    throw new AppError(404, 'Government body not found');
  }

  return updated;
}

export async function deleteGovernmentBody(bodyId) {
  // Single-statement DELETE locks the row atomically and relies on the item FK
  // (23503) to reject referenced bodies without a TOCTOU race.
  let deleted;
  try {
    deleted = await governmentBodiesRepository.deleteGovernmentBody(bodyId);
  } catch (err) {
    if (err?.code === '23503') {
      throw new AppError(
        409,
        'Government body cannot be deleted because it is referenced by existing items',
      );
    }
    throw err;
  }

  if (!deleted) {
    throw new AppError(404, 'Government body not found');
  }
}
