import { LOT_STATUSES } from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import { detectImageExtension } from '../../storage/photo-storage.js';
import * as lotsRepository from './lots.repository.js';

// Same rule as other item edits: only while the parent lot is AVAILABLE.
// Locking the lot first serializes with addListing and other item edits.
async function lockEditableItem(itemId, client) {
  const lotId = await lotsRepository.findItemLotId(itemId, client);
  if (!lotId) throw new AppError(404, 'Item not found');

  const lot = await lotsRepository.lockLotById(lotId, client);
  if (!lot) throw new AppError(404, 'Item not found');
  if (lot.lotStatus !== LOT_STATUSES.AVAILABLE) {
    throw new AppError(
      409,
      'Lot can only be modified while its status is AVAILABLE',
    );
  }

  const item = await lotsRepository.findItemById(itemId, client);
  if (!item) throw new AppError(404, 'Item not found');
  return item;
}

// File clean-up is best effort: a leftover file must never fail a request
// whose database change already committed.
async function removeQuietly(storage, url) {
  try {
    await storage.remove(url);
  } catch (err) {
    console.error('[photos] could not delete', url, err);
  }
}

/**
 * Saves the photo, then points item.photo_url at it. If the DB update fails
 * the new file is removed; the previous file is removed only after COMMIT.
 */
export async function setItemPhoto(itemId, buffer, storage) {
  const extension = detectImageExtension(buffer);
  if (!extension) {
    throw new AppError(400, 'Photo must be a JPEG, PNG or WebP image');
  }

  const url = await storage.save({ buffer, extension });
  let previousUrl;
  let item;
  try {
    item = await withTransaction(async (client) => {
      const current = await lockEditableItem(itemId, client);
      previousUrl = current.photoUrl;
      await lotsRepository.updateItemBase(itemId, { photoUrl: url }, client);
      return lotsRepository.findItemById(itemId, client);
    });
  } catch (err) {
    await removeQuietly(storage, url);
    throw err;
  }

  if (previousUrl && previousUrl !== url)
    await removeQuietly(storage, previousUrl);
  return item;
}

export async function removeItemPhoto(itemId, storage) {
  let previousUrl;
  const item = await withTransaction(async (client) => {
    const current = await lockEditableItem(itemId, client);
    previousUrl = current.photoUrl;
    await lotsRepository.updateItemBase(itemId, { photoUrl: null }, client);
    return lotsRepository.findItemById(itemId, client);
  });

  if (previousUrl) await removeQuietly(storage, previousUrl);
  return item;
}
