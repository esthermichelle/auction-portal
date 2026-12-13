import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import * as repo from './lots.repository.js';

/**
 * Lot and item business rules.
 *
 * Schema notes (migrations/1797025308718_initial-schema.sql on main):
 * - `lot_type` is SINGLE | BULK | SCRAP while `item_type` is CAR | SCRAP.
 *   A SCRAP lot only contains scrap items; SINGLE/BULK lots only cars.
 * - `lot_status` is AVAILABLE | LISTED | SOLD. There is no WITHDRAWN
 *   value, so withdrawing cannot be persisted yet (see withdrawLot).
 * - `car.chassis_number` has no UNIQUE constraint, so duplicates are
 *   checked here (inside the creation transaction) instead of by the DB.
 */

const LOT_TYPES = ['SINGLE', 'BULK', 'SCRAP'];
const ITEM_TYPES = ['CAR', 'SCRAP'];
const LOT_STATUSES = ['AVAILABLE', 'LISTED', 'SOLD'];

function badRequest(message, details) {
  return new AppError(400, message, details);
}

function mapDbError(err) {
  if (err instanceof AppError) {
    return err;
  }
  switch (err?.code) {
    case '23505': // unique_violation
      return new AppError(
        409,
        'A record with the same unique value already exists',
      );
    case '23503': // foreign_key_violation
      return badRequest(
        'Referenced storage site or government body does not exist',
      );
    case '23514': // check_violation
      return badRequest('Value violates a database constraint');
    case '22P02': // invalid_text_representation
      return badRequest('Invalid identifier format');
    default:
      return err;
  }
}

function normalizeEnum(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

/** Accept positive integers given either as numbers or numeric strings. */
function toPositiveInteger(value) {
  const n =
    typeof value === 'string' && /^\d+$/.test(value.trim())
      ? Number(value.trim())
      : value;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function shapeItem(row) {
  const item = {
    item_id: row.item_id,
    item_type: row.item_type,
    description: row.description,
    photo_url: row.photo_url,
    body_id: row.body_id,
    yard_id: row.yard_id,
    lot_id: row.lot_id,
  };
  if (row.item_status !== undefined) {
    item.item_status = row.item_status;
  }
  item.car =
    row.item_type === 'CAR'
      ? {
          chassis_number: row.chassis_number,
          engine_cc: row.engine_cc,
          condition: row.condition,
        }
      : null;
  item.scrap =
    row.item_type === 'SCRAP'
      ? {
          material_type: row.material_type,
          estimated_weight: row.estimated_weight,
        }
      : null;
  return item;
}

async function buildLotDetail(db, lot) {
  const items = await repo.listItemsByLotId(db, lot.lot_id);
  return {
    lot_id: lot.lot_id,
    lot_type: lot.lot_type,
    lot_status: lot.lot_status,
    items: items.map(shapeItem),
  };
}

function validateAndNormalizeItem(raw, index, lotType, details) {
  const path = `items[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    details.push({ path, message: 'Item must be an object' });
    return null;
  }

  // Accept snake_case (documented API) and camelCase payloads.
  const itemTypeRaw = raw.item_type ?? raw.itemType;
  const hasCar = raw.car !== undefined && raw.car !== null;
  const hasScrap = raw.scrap !== undefined && raw.scrap !== null;

  let itemType = normalizeEnum(itemTypeRaw);
  if (itemTypeRaw !== undefined && itemTypeRaw !== null) {
    if (!ITEM_TYPES.includes(itemType)) {
      details.push({
        path: `${path}.item_type`,
        message: `item_type must be one of: ${ITEM_TYPES.join(', ')}`,
      });
      return null;
    }
  } else if (hasCar && !hasScrap) {
    itemType = 'CAR';
  } else if (hasScrap && !hasCar) {
    itemType = 'SCRAP';
  } else {
    details.push({
      path,
      message:
        'Each item must declare item_type or provide exactly one of car/scrap',
    });
    return null;
  }

  if (hasCar && hasScrap) {
    details.push({
      path,
      message: 'An item cannot be both a car and scrap',
    });
    return null;
  }

  // A lot never mixes cars and scrap.
  const expectedItemType = lotType === 'SCRAP' ? 'SCRAP' : 'CAR';
  if (itemType !== expectedItemType) {
    details.push({
      path: `${path}.item_type`,
      message: `Item type ${itemType} does not match lot_type ${lotType}`,
    });
    return null;
  }

  const description = raw.description;
  if (typeof description !== 'string' || !description.trim()) {
    details.push({
      path: `${path}.description`,
      message: 'description is required',
    });
  }

  const yardId = toPositiveInteger(raw.yard_id ?? raw.yardId);
  if (yardId === null) {
    details.push({
      path: `${path}.yard_id`,
      message: 'yard_id must be a positive integer',
    });
  }

  const photoUrl = raw.photo_url ?? raw.photoUrl ?? null;
  if (photoUrl !== null && typeof photoUrl !== 'string') {
    details.push({
      path: `${path}.photo_url`,
      message: 'photo_url must be a string',
    });
  }

  const rawBodyId = raw.body_id ?? raw.bodyId ?? null;

  const normalized = {
    itemType,
    description:
      typeof description === 'string' ? description.trim() : description,
    photoUrl,
    yardId,
    bodyId: rawBodyId === null ? null : toPositiveInteger(rawBodyId),
    car: null,
    scrap: null,
  };

  if (itemType === 'CAR') {
    const car = hasCar ? raw.car : {};
    if (!car || typeof car !== 'object') {
      details.push({
        path: `${path}.car`,
        message: 'car data is required for car items',
      });
      return normalized;
    }
    // body_id lives on `item` in the schema; also accept car.body_id.
    if (normalized.bodyId === null) {
      normalized.bodyId = car.body_id ?? car.bodyId ?? null;
    }
    if (typeof car.chassis_number !== 'string' || !car.chassis_number.trim()) {
      details.push({
        path: `${path}.car.chassis_number`,
        message: 'chassis_number is required for car items',
      });
    }
    normalized.bodyId = toPositiveInteger(normalized.bodyId);
    if (normalized.bodyId === null) {
      details.push({
        path: `${path}.body_id`,
        message: 'body_id is required for car items',
      });
    }
    const engineCcRaw = car.engine_cc ?? car.engineCc ?? null;
    const engineCc =
      engineCcRaw === null ? null : toPositiveInteger(engineCcRaw);
    if (engineCcRaw !== null && engineCc === null) {
      details.push({
        path: `${path}.car.engine_cc`,
        message: 'engine_cc must be a positive integer',
      });
    }
    normalized.car = {
      chassisNumber:
        typeof car.chassis_number === 'string'
          ? car.chassis_number.trim()
          : car.chassis_number,
      engineCc,
      condition: car.condition ?? null,
    };
  } else {
    const scrap = hasScrap ? raw.scrap : {};
    if (!scrap || typeof scrap !== 'object') {
      details.push({
        path: `${path}.scrap`,
        message: 'scrap data is required for scrap items',
      });
      return normalized;
    }
    // `scrap.estimated_weight` is NOT NULL in the schema, so it is required here.
    if (
      typeof scrap.material_type !== 'string' ||
      !scrap.material_type.trim()
    ) {
      details.push({
        path: `${path}.scrap.material_type`,
        message: 'material_type is required for scrap items',
      });
    }
    const estimatedWeight = scrap.estimated_weight ?? scrap.estimatedWeight;
    if (
      estimatedWeight === undefined ||
      estimatedWeight === null ||
      Number.isNaN(Number(estimatedWeight)) ||
      Number(estimatedWeight) <= 0
    ) {
      details.push({
        path: `${path}.scrap.estimated_weight`,
        message:
          'estimated_weight (greater than 0) is required for scrap items',
      });
    }
    normalized.scrap = {
      materialType:
        typeof scrap.material_type === 'string'
          ? scrap.material_type.trim()
          : scrap.material_type,
      estimatedWeight,
    };
  }

  if (
    normalized.bodyId !== null &&
    (!Number.isSafeInteger(normalized.bodyId) || normalized.bodyId <= 0)
  ) {
    details.push({
      path: `${path}.body_id`,
      message: 'body_id must be a positive integer',
    });
  }

  return normalized;
}

export async function createLot(payload) {
  const details = [];
  const lotType = normalizeEnum(payload?.lot_type ?? payload?.lotType);

  if (!LOT_TYPES.includes(lotType)) {
    details.push({
      path: 'lot_type',
      message: `lot_type must be one of: ${LOT_TYPES.join(', ')}`,
    });
  }

  const rawItems = payload?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    details.push({ path: 'items', message: 'At least one item is required' });
  }

  const items = Array.isArray(rawItems)
    ? rawItems.map((raw, i) =>
        validateAndNormalizeItem(raw, i, lotType, details),
      )
    : [];

  // Duplicate chassis numbers inside the same request.
  const seenChassis = new Set();
  for (const [i, item] of items.entries()) {
    const chassis = item?.car?.chassisNumber;
    if (typeof chassis === 'string' && chassis) {
      if (seenChassis.has(chassis)) {
        details.push({
          path: `items[${i}].car.chassis_number`,
          message: `Duplicate chassis_number "${chassis}" in request`,
        });
      }
      seenChassis.add(chassis);
    }
  }

  if (details.length > 0) {
    throw badRequest('Validation failed', details);
  }

  try {
    return await withTransaction(async (client) => {
      // Stop-gap until car.chassis_number gets a UNIQUE constraint: serialise
      // concurrent creations per chassis number with transaction advisory locks.
      const chassisNumbers = [
        ...new Set(
          items
            .filter((item) => item.car)
            .map((item) => item.car.chassisNumber),
        ),
      ].sort();
      for (const chassis of chassisNumbers) {
        await repo.lockChassisNumber(client, chassis);
      }

      for (const item of items) {
        if (item.car) {
          const exists = await repo.chassisNumberExists(
            client,
            item.car.chassisNumber,
          );
          if (exists) {
            throw new AppError(
              409,
              `A car with chassis_number "${item.car.chassisNumber}" already exists`,
            );
          }
        }
      }

      const lot = await repo.insertLot(client, lotType);
      for (const item of items) {
        const inserted = await repo.insertItem(client, {
          ...item,
          lotId: lot.lot_id,
        });
        if (item.itemType === 'CAR') {
          await repo.insertCar(client, {
            ...item.car,
            itemId: inserted.item_id,
          });
        } else {
          await repo.insertScrap(client, {
            ...item.scrap,
            itemId: inserted.item_id,
          });
        }
      }
      return buildLotDetail(client, lot);
    });
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function listLots(status) {
  let normalizedStatus = null;
  if (status !== undefined && status !== null && status !== '') {
    normalizedStatus = normalizeEnum(status);
    if (!LOT_STATUSES.includes(normalizedStatus)) {
      throw badRequest(`status must be one of: ${LOT_STATUSES.join(', ')}`);
    }
  }
  const rows = await repo.listLots(pool, normalizedStatus);
  return rows.map((row) => ({
    lot_id: row.lot_id,
    lot_type: row.lot_type,
    lot_status: row.lot_status,
    item_count: row.item_count,
  }));
}

export async function getLot(lotId) {
  const lot = await repo.findLotById(pool, lotId);
  if (!lot) {
    throw new AppError(404, 'Lot not found');
  }
  return buildLotDetail(pool, lot);
}

export async function updateItem(itemId, patch) {
  const details = [];
  const fields = {};

  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw badRequest('Validation failed', [
      { path: 'body', message: 'Request body must be an object' },
    ]);
  }

  const allowed = ['description', 'photo_url'];
  const unknown = Object.keys(patch).filter(
    (key) => !allowed.includes(key),
  );
  if (unknown.length > 0) {
    throw badRequest(
      'Validation failed',
      unknown.map((key) => ({
        path: key,
        message: `Unknown field: ${key}. Only ${allowed.join(' and ')} can be updated`,
      })),
    );
  }

  if (patch.description !== undefined) {
    if (typeof patch.description !== 'string' || !patch.description.trim()) {
      details.push({
        path: 'description',
        message: 'description must be a non-empty string',
      });
    } else {
      fields.description = patch.description.trim();
    }
  }
  if (patch.photo_url !== undefined) {
    if (patch.photo_url !== null && typeof patch.photo_url !== 'string') {
      details.push({
        path: 'photo_url',
        message: 'photo_url must be a string or null',
      });
    } else {
      fields.photoUrl = patch.photo_url;
    }
  }

  if (details.length > 0) {
    throw badRequest('Validation failed', details);
  }
  if (Object.keys(fields).length === 0) {
    throw badRequest('Validation failed', [
      {
        path: 'body',
        message: 'Provide description and/or photo_url to update',
      },
    ]);
  }

  try {
    const updated = await repo.updateItem(pool, itemId, fields);
    if (!updated) {
      throw new AppError(404, 'Item not found');
    }
    return updated;
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function withdrawLot(lotId) {
  const lot = await repo.findLotById(pool, lotId);
  if (!lot) {
    throw new AppError(404, 'Lot not found');
  }
  if (lot.lot_status !== 'AVAILABLE') {
    throw new AppError(
      409,
      `Only an available lot can be withdrawn (current lot_status: ${lot.lot_status})`,
    );
  }
  if (await repo.hasLiveListing(pool, lotId)) {
    throw new AppError(409, 'A lot with a live listing cannot be withdrawn');
  }
  // The lot/withdrawal preconditions hold, but the current schema only
  // allows lot_status IN ('AVAILABLE', 'LISTED', 'SOLD') — there is no
  // 'WITHDRAWN' value to write. Persisting a withdrawal needs a schema
  // change (new migration), which is out of scope for this issue.
  throw new AppError(
    409,
    'Withdrawn lots are not supported by the current schema: lot_status has no WITHDRAWN value (needs a migration)',
  );
}
