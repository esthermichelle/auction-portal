import { AppError } from '../../errors/AppError.js';
import * as repo from './reference.repository.js';

/**
 * Storage-site and government-body rules: readable by any authenticated
 * user, writable by Admins only (enforced in the routes).
 */

function requireNonEmptyString(value, field, details) {
  if (typeof value !== 'string' || !value.trim()) {
    details.push({
      path: field,
      message: `${field} is required and must be a non-empty string`,
    });
    return undefined;
  }
  return value.trim();
}

function optionalString(value, field, details) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    details.push({ path: field, message: `${field} must be a string` });
    return undefined;
  }
  return value;
}

function validationError(details) {
  return new AppError(400, 'Validation failed', details);
}

function mapDbError(err) {
  if (err instanceof AppError) {
    return err;
  }
  if (err?.code === '23505') {
    return new AppError(
      409,
      'A record with the same unique value already exists',
    );
  }
  if (err?.code === '23514' || err?.code === '22P02') {
    return new AppError(400, 'Validation failed');
  }
  return err;
}

export async function listStorageSites() {
  return repo.listStorageSites();
}

export async function createStorageSite(payload) {
  const details = [];
  const yardName = requireNonEmptyString(
    payload?.yard_name ?? payload?.yardName,
    'yard_name',
    details,
  );
  const location = requireNonEmptyString(
    payload?.location,
    'location',
    details,
  );
  if (details.length > 0) {
    throw validationError(details);
  }
  try {
    return await repo.insertStorageSite(null, { yardName, location });
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function updateStorageSite(yardId, payload) {
  const details = [];
  const fields = {};
  if (payload?.yard_name !== undefined || payload?.yardName !== undefined) {
    const value = requireNonEmptyString(
      payload.yard_name ?? payload.yardName,
      'yard_name',
      details,
    );
    if (value !== undefined) fields.yardName = value;
  }
  if (payload?.location !== undefined) {
    const value = requireNonEmptyString(payload.location, 'location', details);
    if (value !== undefined) fields.location = value;
  }
  if (details.length > 0) {
    throw validationError(details);
  }
  if (Object.keys(fields).length === 0) {
    throw validationError([
      { path: 'body', message: 'Provide at least one field to update' },
    ]);
  }
  try {
    const updated = await repo.updateStorageSite(null, yardId, fields);
    if (!updated) {
      throw new AppError(404, 'Storage site not found');
    }
    return updated;
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function listGovernmentBodies() {
  return repo.listGovernmentBodies();
}

export async function createGovernmentBody(payload) {
  const details = [];
  const bodyName = requireNonEmptyString(
    payload?.body_name ?? payload?.bodyName,
    'body_name',
    details,
  );
  const contactInformation = optionalString(
    payload?.contact_information ?? payload?.contactInformation,
    'contact_information',
    details,
  );
  if (details.length > 0) {
    throw validationError(details);
  }
  try {
    return await repo.insertGovernmentBody(null, {
      bodyName,
      contactInformation,
    });
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function updateGovernmentBody(bodyId, payload) {
  const details = [];
  const fields = {};
  if (payload?.body_name !== undefined || payload?.bodyName !== undefined) {
    const value = requireNonEmptyString(
      payload.body_name ?? payload.bodyName,
      'body_name',
      details,
    );
    if (value !== undefined) fields.bodyName = value;
  }
  if (
    payload?.contact_information !== undefined ||
    payload?.contactInformation !== undefined
  ) {
    const value = optionalString(
      payload.contact_information ?? payload.contactInformation,
      'contact_information',
      details,
    );
    if (value !== undefined) fields.contactInformation = value;
  }
  if (details.length > 0) {
    throw validationError(details);
  }
  if (Object.keys(fields).length === 0) {
    throw validationError([
      { path: 'body', message: 'Provide at least one field to update' },
    ]);
  }
  try {
    const updated = await repo.updateGovernmentBody(null, bodyId, fields);
    if (!updated) {
      throw new AppError(404, 'Government body not found');
    }
    return updated;
  } catch (err) {
    throw mapDbError(err);
  }
}
