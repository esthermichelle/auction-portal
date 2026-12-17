import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_URL_PATH = '/uploads/items';

// Only these types are accepted, identified by their first bytes. The file
// name and Content-Type the client sends are never trusted.
const SIGNATURES = [
  {
    extension: 'jpg',
    matches: (b) =>
      b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    extension: 'png',
    matches: (b) =>
      b.length >= 8 &&
      b
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    extension: 'webp',
    matches: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

/** Returns 'jpg' | 'png' | 'webp', or null when the bytes are not one of them. */
export function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  return (
    SIGNATURES.find((signature) => signature.matches(buffer))?.extension ?? null
  );
}

const STORED_NAME_REGEX = /^[0-9a-f]{32}\.(jpg|png|webp)$/;

/**
 * Stores item photos on the local disk. Any replacement (e.g. Cloudinary)
 * only needs the same two methods:
 *   save({ buffer, extension }) -> public https/http URL
 *   remove(url)                 -> deletes it if this store owns it
 */
export function createLocalPhotoStorage({ uploadsDir, publicApiUrl }) {
  const itemsDir = path.join(uploadsDir, 'items');
  const urlPrefix = `${publicApiUrl}${PHOTO_URL_PATH}/`;

  return {
    itemsDir,

    async save({ buffer, extension }) {
      await fs.mkdir(itemsDir, { recursive: true });
      const name = `${crypto.randomBytes(16).toString('hex')}.${extension}`;
      // 'wx' never overwrites an existing file.
      await fs.writeFile(path.join(itemsDir, name), buffer, { flag: 'wx' });
      return `${urlPrefix}${name}`;
    },

    // Ignores URLs it does not own (external https links typed by a Seller).
    async remove(url) {
      if (typeof url !== 'string' || !url.startsWith(urlPrefix)) return false;
      const name = url.slice(urlPrefix.length);
      if (!STORED_NAME_REGEX.test(name)) return false;
      try {
        await fs.unlink(path.join(itemsDir, name));
        return true;
      } catch (err) {
        if (err.code === 'ENOENT') return false;
        throw err;
      }
    },
  };
}
