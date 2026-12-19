import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createLocalPhotoStorage } from '../../src/storage/photo-storage.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createBidder,
  createItem,
  createLot,
  createSeller,
} from '../helpers/factories.js';
import { createAuth } from '../helpers/payments-fixtures.js';

const PUBLIC_API_URL = 'http://api.test';
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(64, 2),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x40, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(64, 3),
]);

let uploadsDir;
let storage;
let app;

beforeAll(() => {
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'item-photos-'));
  storage = createLocalPhotoStorage({
    uploadsDir,
    publicApiUrl: PUBLIC_API_URL,
  });
  app = createApp({ photoStorage: storage });
});

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  fs.rmSync(storage.itemsDir, { recursive: true, force: true });
});

afterAll(async () => {
  fs.rmSync(uploadsDir, { recursive: true, force: true });
  await pool.end();
});

function storedFiles() {
  return fs.existsSync(storage.itemsDir)
    ? fs.readdirSync(storage.itemsDir)
    : [];
}

function fileNameOf(url) {
  return url.slice(`${PUBLIC_API_URL}/uploads/items/`.length);
}

async function sellerWithItem({ lotStatus = 'AVAILABLE' } = {}) {
  const seller = await createSeller();
  const auth = await createAuth(seller.userId);
  const { lotId } = await createLot({ lotStatus });
  const item = await createItem({ lotId });
  return { auth, itemId: String(item.itemId) };
}

function upload(
  itemId,
  auth,
  buffer,
  { field = 'photo', filename = 'car.png', contentType = 'image/png' } = {},
) {
  let req = request(app).put(`/api/items/${itemId}/photo`);
  if (auth)
    req = req.set('Cookie', auth.cookie).set('X-CSRF-Token', auth.csrfToken);
  return req.attach(field, buffer, { filename, contentType });
}

describe('PUT /api/items/:itemId/photo', () => {
  it('stores a PNG under a random name, saves its URL and serves it cross-origin', async () => {
    const { auth, itemId } = await sellerWithItem();

    const res = await upload(itemId, auth, PNG).expect(200);

    expect(res.body.itemId).toBe(itemId);
    expect(res.body.photoUrl).toMatch(
      /^http:\/\/api\.test\/uploads\/items\/[0-9a-f]{32}\.png$/,
    );
    expect(storedFiles()).toEqual([fileNameOf(res.body.photoUrl)]);

    const { rows } = await pool.query(
      'SELECT photo_url FROM item WHERE item_id = $1',
      [itemId],
    );
    expect(rows[0].photo_url).toBe(res.body.photoUrl);

    const served = await request(app)
      .get(`/uploads/items/${fileNameOf(res.body.photoUrl)}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(served.body, PNG)).toBe(0);
  });

  it('names the file by its real type, not the name or type the client sent', async () => {
    const { auth, itemId } = await sellerWithItem();

    const res = await upload(itemId, auth, WEBP, {
      filename: 'photo.png',
      contentType: 'image/png',
    }).expect(200);

    expect(res.body.photoUrl).toMatch(/\.webp$/);
  });

  it('replaces the previous photo and deletes its file', async () => {
    const { auth, itemId } = await sellerWithItem();
    const first = await upload(itemId, auth, PNG).expect(200);

    const second = await upload(itemId, auth, JPEG, {
      filename: 'b.jpg',
      contentType: 'image/jpeg',
    }).expect(200);

    expect(second.body.photoUrl).toMatch(/\.jpg$/);
    expect(storedFiles()).toEqual([fileNameOf(second.body.photoUrl)]);
    expect(first.body.photoUrl).not.toBe(second.body.photoUrl);
  });

  it('leaves an external photo URL alone when replacing it', async () => {
    const { auth, itemId } = await sellerWithItem();
    await pool.query(
      "UPDATE item SET photo_url = 'https://cdn.example.eg/x.jpg' WHERE item_id = $1",
      [itemId],
    );

    const res = await upload(itemId, auth, PNG).expect(200);

    expect(res.body.photoUrl).toMatch(/^http:\/\/api\.test\//);
    expect(storedFiles()).toHaveLength(1);
  });

  it.each([
    [
      'plain text renamed to .png',
      Buffer.from('definitely not an image'),
      'x.png',
      'image/png',
    ],
    [
      'an SVG',
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ),
      'x.svg',
      'image/svg+xml',
    ],
    ['a GIF', Buffer.from('GIF89a......'), 'x.gif', 'image/gif'],
  ])(
    'rejects %s with 400 and stores nothing',
    async (_label, buffer, filename, contentType) => {
      const { auth, itemId } = await sellerWithItem();

      const res = await upload(itemId, auth, buffer, {
        filename,
        contentType,
      }).expect(400);

      expect(res.body.error).toBe('Photo must be a JPEG, PNG or WebP image');
      expect(storedFiles()).toEqual([]);
    },
  );

  it('rejects files over 5 MB with 413', async () => {
    const { auth, itemId } = await sellerWithItem();
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);

    const res = await upload(itemId, auth, big).expect(413);

    expect(res.body.error).toBe('Photo must be 5 MB or smaller');
    expect(storedFiles()).toEqual([]);
  });

  it('rejects a wrong field name, extra fields and a missing file with 400', async () => {
    const { auth, itemId } = await sellerWithItem();

    await upload(itemId, auth, PNG, { field: 'image' }).expect(400);
    await request(app)
      .put(`/api/items/${itemId}/photo`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', auth.csrfToken)
      .field('note', 'hi')
      .attach('photo', PNG, 'a.png')
      .expect(400);
    const json = await request(app)
      .put(`/api/items/${itemId}/photo`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ photoUrl: 'https://x.eg/a.png' })
      .expect(400);
    expect(json.body.error).toMatch(/multipart\/form-data/);
    expect(storedFiles()).toEqual([]);
  });

  it('refuses anonymous users, non-sellers and missing CSRF before reading the file', async () => {
    const { itemId } = await sellerWithItem();
    const bidder = await createBidder();
    const bidderAuth = await createAuth(bidder.userId);
    const seller = await createSeller();
    const sellerAuth = await createAuth(seller.userId);

    await upload(itemId, null, PNG).expect(401);
    await upload(itemId, bidderAuth, PNG).expect(403);
    await request(app)
      .put(`/api/items/${itemId}/photo`)
      .set('Cookie', sellerAuth.cookie)
      .attach('photo', PNG, 'a.png')
      .expect(403);
    expect(storedFiles()).toEqual([]);
  });

  it('returns 409 for a lot that is no longer AVAILABLE and removes the new file', async () => {
    const { auth, itemId } = await sellerWithItem({ lotStatus: 'LISTED' });

    const res = await upload(itemId, auth, PNG).expect(409);

    expect(res.body.error).toBe(
      'Lot can only be modified while its status is AVAILABLE',
    );
    expect(storedFiles()).toEqual([]);
  });

  it('returns 404 for an unknown item and removes the new file', async () => {
    const { auth } = await sellerWithItem();

    await upload('999999999', auth, PNG).expect(404);

    expect(storedFiles()).toEqual([]);
  });
});

describe('DELETE /api/items/:itemId/photo', () => {
  it('clears the photo and deletes its file', async () => {
    const { auth, itemId } = await sellerWithItem();
    await upload(itemId, auth, PNG).expect(200);

    const res = await request(app)
      .delete(`/api/items/${itemId}/photo`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', auth.csrfToken)
      .expect(200);

    expect(res.body.photoUrl).toBeNull();
    expect(storedFiles()).toEqual([]);
  });

  it('keeps the photo when the lot is no longer AVAILABLE', async () => {
    const { auth, itemId } = await sellerWithItem();
    const uploaded = await upload(itemId, auth, PNG).expect(200);
    await pool.query(
      "UPDATE lot SET lot_status = 'LISTED' WHERE lot_id = (SELECT lot_id FROM item WHERE item_id = $1)",
      [itemId],
    );

    await request(app)
      .delete(`/api/items/${itemId}/photo`)
      .set('Cookie', auth.cookie)
      .set('X-CSRF-Token', auth.csrfToken)
      .expect(409);

    expect(storedFiles()).toEqual([fileNameOf(uploaded.body.photoUrl)]);
  });
});

describe('GET /uploads/items', () => {
  it('serves no directory listing, dotfiles or paths outside the folder', async () => {
    fs.mkdirSync(storage.itemsDir, { recursive: true });
    fs.writeFileSync(path.join(storage.itemsDir, '.secret'), 'x');
    fs.writeFileSync(path.join(uploadsDir, 'outside.txt'), 'x');

    await request(app).get('/uploads/items/').expect(404);
    await request(app).get('/uploads/items/.secret').expect(404);
    for (const p of [
      '/uploads/items/../outside.txt',
      '/uploads/items/..%2Foutside.txt',
      '/uploads/items/%2e%2e/outside.txt',
    ]) {
      const res = await request(app).get(p);
      expect(res.status).not.toBe(200);
    }
  });
});
