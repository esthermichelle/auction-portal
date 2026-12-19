import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createLocalPhotoStorage,
  detectImageExtension,
} from '../../src/storage/photo-storage.js';

describe('detectImageExtension', () => {
  it.each([
    ['jpg', [0xff, 0xd8, 0xff, 0xdb, 0, 0]],
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]],
    ['webp', [...Buffer.from('RIFF'), 1, 2, 3, 4, ...Buffer.from('WEBP')]],
  ])('detects %s from its first bytes', (extension, bytes) => {
    expect(detectImageExtension(Buffer.from(bytes))).toBe(extension);
  });

  it.each([
    ['empty', Buffer.alloc(0)],
    ['GIF', Buffer.from('GIF89a')],
    ['SVG', Buffer.from('<svg></svg>')],
    ['RIFF that is not WEBP (WAV)', Buffer.from('RIFF....WAVEfmt ')],
    ['truncated PNG', Buffer.from([0x89, 0x50, 0x4e, 0x47])],
    ['not a buffer', 'ffd8ff'],
  ])('rejects %s', (_label, value) => {
    expect(detectImageExtension(value)).toBeNull();
  });
});

describe('createLocalPhotoStorage', () => {
  const dirs = [];
  afterEach(() => {
    for (const dir of dirs.splice(0))
      fs.rmSync(dir, { recursive: true, force: true });
  });

  function makeStorage() {
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-storage-'));
    dirs.push(uploadsDir);
    return {
      uploadsDir,
      storage: createLocalPhotoStorage({
        uploadsDir,
        publicApiUrl: 'https://api.eg',
      }),
    };
  }

  it('saves under a random name and removes only its own files', async () => {
    const { uploadsDir, storage } = makeStorage();
    const victim = path.join(uploadsDir, 'keep.txt');
    fs.writeFileSync(victim, 'x');

    const url = await storage.save({
      buffer: Buffer.from('img'),
      extension: 'png',
    });
    const again = await storage.save({
      buffer: Buffer.from('img'),
      extension: 'png',
    });

    expect(url).toMatch(
      /^https:\/\/api\.eg\/uploads\/items\/[0-9a-f]{32}\.png$/,
    );
    expect(again).not.toBe(url);
    expect(
      await storage.remove('https://cdn.example.eg/uploads/items/a.png'),
    ).toBe(false);
    expect(
      await storage.remove('https://api.eg/uploads/items/../keep.txt'),
    ).toBe(false);
    expect(await storage.remove(null)).toBe(false);
    expect(await storage.remove(url)).toBe(true);
    expect(await storage.remove(url)).toBe(false);
    expect(fs.existsSync(victim)).toBe(true);
    expect(fs.readdirSync(storage.itemsDir)).toHaveLength(1);
  });
});
