import {
  ITEM_TYPES,
  LOT_STATUSES,
  LOT_TYPES,
} from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as lotsRepository from './lots.repository.js';

function rethrowChassisConflict(err) {
  if (
    err?.code === '23505' &&
    err?.constraint === 'uq_car_chassis_number_lower'
  ) {
    throw new AppError(409, 'A car with this chassis number already exists');
  }
  throw err;
}

async function requireLockedAvailableLot(lotId, client) {
  const lot = await lotsRepository.lockLotById(lotId, client);
  if (!lot) {
    throw new AppError(404, 'Lot not found');
  }

  if (lot.lotStatus !== LOT_STATUSES.AVAILABLE) {
    throw new AppError(
      409,
      'Lot can only be modified while its status is AVAILABLE',
    );
  }

  return lot;
}

async function assertReferencesExist({ yardId, bodyIds = [] }, client) {
  if (yardId !== undefined) {
    const yardExists = await lotsRepository.lockStorageSiteExists(
      yardId,
      client,
    );
    if (!yardExists) {
      throw new AppError(404, 'Storage site not found');
    }
  }

  const distinctBodyIds = [...new Set(bodyIds.filter(Boolean))].sort((a, b) =>
    BigInt(a) < BigInt(b) ? -1 : 1,
  );
  if (distinctBodyIds.length > 0) {
    const bodiesExist = await lotsRepository.lockGovernmentBodiesExist(
      distinctBodyIds,
      client,
    );
    if (!bodiesExist) {
      throw new AppError(404, 'Government body not found');
    }
  }
}

export async function listLots({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  ...filters
} = {}) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } = await lotsRepository.findLots(filters, {
    limit,
    offset,
  });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getLotById(lotId) {
  const lot = await lotsRepository.findLotById(lotId);
  if (!lot) {
    throw new AppError(404, 'Lot not found');
  }

  return lot;
}

export async function createLot({ lotType, yardId, items }) {
  return withTransaction(async (client) => {
    await assertReferencesExist(
      { yardId, bodyIds: items.map((item) => item.bodyId) },
      client,
    );

    const lot = await lotsRepository.insertLot(lotType, client);

    try {
      for (const item of items) {
        await lotsRepository.insertItemWithSubtype(
          { lotId: lot.lotId, yardId, item },
          client,
        );
      }
    } catch (err) {
      rethrowChassisConflict(err);
    }

    return lotsRepository.findLotById(lot.lotId, client);
  });
}

export async function updateLotYard(lotId, { yardId }) {
  return withTransaction(async (client) => {
    await requireLockedAvailableLot(lotId, client);
    await assertReferencesExist({ yardId }, client);
    await lotsRepository.updateLotItemsYard(lotId, yardId, client);

    return lotsRepository.findLotById(lotId, client);
  });
}

export async function deleteLot(lotId) {
  await withTransaction(async (client) => {
    await requireLockedAvailableLot(lotId, client);

    if (await lotsRepository.hasAuctionListings(lotId, client)) {
      throw new AppError(
        409,
        'Lot cannot be deleted because it has auction listing history',
      );
    }

    await lotsRepository.deleteLotCascade(lotId, client);
  });
}

export async function addItemToLot(lotId, itemData) {
  return withTransaction(async (client) => {
    const lot = await requireLockedAvailableLot(lotId, client);

    if (lot.lotType === LOT_TYPES.SINGLE) {
      throw new AppError(409, 'SINGLE lots can only contain one CAR item');
    }

    const expectedItemType =
      lot.lotType === LOT_TYPES.SCRAP ? ITEM_TYPES.SCRAP : ITEM_TYPES.CAR;
    if (itemData.itemType !== expectedItemType) {
      throw new AppError(
        400,
        `${lot.lotType} lots can only contain ${expectedItemType} items`,
      );
    }

    if (await lotsRepository.hasAuctionListings(lotId, client)) {
      throw new AppError(
        409,
        'Cannot add items to a lot that has auction listing history',
      );
    }

    const yardId = await lotsRepository.findLotYardId(lotId, client);
    if (!yardId) {
      throw new AppError(409, 'Lot has no storage site assigned');
    }

    await assertReferencesExist(
      { yardId, bodyIds: [itemData.bodyId] },
      client,
    );

    let itemId;
    try {
      itemId = await lotsRepository.insertItemWithSubtype(
        { lotId, yardId, item: itemData },
        client,
      );
    } catch (err) {
      rethrowChassisConflict(err);
    }

    return lotsRepository.findItemById(itemId, client);
  });
}

export async function updateItem(itemId, patch) {
  return withTransaction(async (client) => {
    const lotId = await lotsRepository.findItemLotId(itemId, client);
    if (!lotId) {
      throw new AppError(404, 'Item not found');
    }

    // Lock parent lot FOR UPDATE before mutating the item so a concurrent
    // Phase 3 addListing cannot flip lot_status to LISTED mid-update.
    await requireLockedAvailableLot(lotId, client);

    const item = await lotsRepository.findItemById(itemId, client);
    if (!item) {
      throw new AppError(404, 'Item not found');
    }

    const hasBasePatch =
      patch.description !== undefined ||
      patch.photoUrl !== undefined ||
      patch.bodyId !== undefined;
    const hasCarPatch =
      patch.chassisNumber !== undefined ||
      patch.engineCc !== undefined ||
      patch.condition !== undefined;
    const hasScrapPatch =
      patch.materialType !== undefined || patch.estimatedWeight !== undefined;

    if (item.itemType === ITEM_TYPES.CAR && hasScrapPatch) {
      throw new AppError(400, 'Scrap fields cannot be updated on a CAR item');
    }
    if (item.itemType === ITEM_TYPES.SCRAP && hasCarPatch) {
      throw new AppError(400, 'Car fields cannot be updated on a SCRAP item');
    }

    if (patch.bodyId) {
      await assertReferencesExist({ bodyIds: [patch.bodyId] }, client);
    }

    if (hasBasePatch) {
      await lotsRepository.updateItemBase(itemId, patch, client);
    }

    if (hasCarPatch) {
      try {
        await lotsRepository.updateCarSubtype(itemId, patch, client);
      } catch (err) {
        rethrowChassisConflict(err);
      }
    }

    if (hasScrapPatch) {
      await lotsRepository.updateScrapSubtype(itemId, patch, client);
    }

    return lotsRepository.findItemById(itemId, client);
  });
}

export async function deleteItem(itemId) {
  await withTransaction(async (client) => {
    const lotId = await lotsRepository.findItemLotId(itemId, client);
    if (!lotId) {
      throw new AppError(404, 'Item not found');
    }

    const lot = await requireLockedAvailableLot(lotId, client);

    const item = await lotsRepository.findItemById(itemId, client);
    if (!item) {
      throw new AppError(404, 'Item not found');
    }

    if (await lotsRepository.hasAuctionListings(lotId, client)) {
      throw new AppError(
        409,
        'Cannot remove items from a lot that has auction listing history',
      );
    }

    const itemCount = await lotsRepository.countLotItems(lotId, client);

    if (lot.lotType === LOT_TYPES.SINGLE) {
      throw new AppError(
        409,
        'Cannot remove the only item from a SINGLE lot; delete the lot instead',
      );
    }
    if (lot.lotType === LOT_TYPES.BULK && itemCount <= 2) {
      throw new AppError(
        409,
        'BULK lots must contain at least 2 cars; delete the lot instead',
      );
    }
    if (lot.lotType === LOT_TYPES.SCRAP && itemCount <= 1) {
      throw new AppError(
        409,
        'SCRAP lots must contain at least 1 item; delete the lot instead',
      );
    }

    await lotsRepository.deleteItemWithSubtype(itemId, item.itemType, client);
  });
}
