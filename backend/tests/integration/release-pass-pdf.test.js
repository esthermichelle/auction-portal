import puppeteer from 'puppeteer';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { AppError } from '../../src/errors/AppError.js';
import { pool } from '../../src/db/pool.js';
import { payInstallment } from '../../src/modules/payments/payments.service.js';
import { issueReleasePass } from '../../src/modules/release-passes/release-passes.service.js';
import { createPdfRenderer } from '../../src/pdf/pdf-renderer.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createItem,
  createSeller,
  createStorageSite,
} from '../helpers/factories.js';
import { createAuth, seedWonListing } from '../helpers/payments-fixtures.js';

// Records the HTML instead of starting Chrome, so access rules are tested fast.
const stub = {
  calls: [],
  failWith: null,
  async render(html) {
    if (this.failWith) throw this.failWith;
    this.calls.push(html);
    return Buffer.from('%PDF-1.4 stub');
  },
  async close() {},
};
const app = createApp({ pdfRenderer: stub });

beforeEach(async () => {
  await resetDatabase();
  stub.calls = [];
  stub.failWith = null;
});

afterAll(async () => {
  await pool.end();
});

let chassis = 1;

async function seedIssuedPass() {
  const won = await seedWonListing({ winningPrice: '1250000.50' });
  const { yardId } = await createStorageSite({
    yardName: 'ساحة بورسعيد',
    location: 'ميناء بورسعيد',
  });
  const item = await createItem({
    lotId: won.lot.lotId,
    yardId,
    itemType: 'CAR',
    description: 'تويوتا كورولا 2018',
  });
  await pool.query(
    `INSERT INTO car (item_id, item_type, chassis_number, engine_cc, condition)
     VALUES ($1, 'CAR', $2, 1600, 'جيدة')`,
    [item.itemId, `JTDPDF${String(chassis++).padStart(11, '0')}`],
  );
  await payInstallment(won.bidder.userId, won.downPayment.paymentId);
  await payInstallment(won.bidder.userId, won.finalBalance.paymentId);
  const pass = await issueReleasePass(won.seller.userId, won.listing.listingId);
  return { ...won, pass };
}

function getPdf(listingId, auth) {
  const req = request(app).get(`/api/listings/${listingId}/release-pass/pdf`);
  return auth ? req.set('Cookie', auth.cookie) : req;
}

describe('GET /api/listings/:listingId/release-pass/pdf', () => {
  it('gives the winner an Arabic PDF download that is never cached', async () => {
    const { bidder, listing, pass } = await seedIssuedPass();

    const res = await getPdf(
      listing.listingId,
      await createAuth(bidder.userId),
    ).expect(200);

    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="release-pass-${pass.releasePassCode}.pdf"`,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(res.body).toString()).toBe('%PDF-1.4 stub');

    const html = stub.calls[0];
    expect(html).toContain('تصريح إفراج جمركي');
    expect(html).toContain(pass.releasePassCode);
    expect(html).toContain('١٬٢٥٠٬٠٠٠٫٥٠');
    expect(html).toContain('تويوتا كورولا 2018');
    expect(html).toContain('ساحة بورسعيد');
  });

  it('lets the owning seller and any admin download it', async () => {
    const { seller, listing } = await seedIssuedPass();
    const admin = await createAdmin();

    await getPdf(listing.listingId, await createAuth(seller.userId)).expect(
      200,
    );
    await getPdf(listing.listingId, await createAuth(admin.userId)).expect(200);
  });

  it('refuses other bidders, other sellers and anonymous users without rendering', async () => {
    const { listing } = await seedIssuedPass();
    const otherBidder = await createBidder();
    const otherSeller = await createSeller();

    await getPdf(
      listing.listingId,
      await createAuth(otherBidder.userId),
    ).expect(403);
    await getPdf(
      listing.listingId,
      await createAuth(otherSeller.userId),
    ).expect(403);
    await getPdf(listing.listingId).expect(401);
    expect(stub.calls).toEqual([]);
  });

  it('returns 404 when no pass was issued, and 400 for a bad id', async () => {
    const won = await seedWonListing();
    const auth = await createAuth(won.bidder.userId);

    await getPdf(won.listing.listingId, auth).expect(404);
    await getPdf('abc', auth).expect(400);
  });

  it('passes a 503 from the renderer through as JSON', async () => {
    const { bidder, listing } = await seedIssuedPass();
    stub.failWith = new AppError(
      503,
      'PDF generation is not available right now',
    );

    const res = await getPdf(
      listing.listingId,
      await createAuth(bidder.userId),
    ).expect(503);

    expect(res.body).toEqual({
      error: 'PDF generation is not available right now',
    });
  });
});

describe('real PDF with headless Chrome', () => {
  let renderer;
  let chromeAvailable = false;

  beforeAll(async () => {
    try {
      const browser = await puppeteer.launch({ headless: 'shell' });
      await browser.close();
      chromeAvailable = true;
      renderer = createPdfRenderer();
    } catch {
      console.warn(
        '[release-pass-pdf] headless Chrome not installed; run `npm run setup:pdf` to include this test',
      );
    }
  }, 60_000);

  afterAll(async () => {
    await renderer?.close();
  });

  it('renders a valid PDF that uses the bundled Arabic font', async (ctx) => {
    if (!chromeAvailable) ctx.skip();
    const { bidder, listing } = await seedIssuedPass();
    const realApp = createApp({ pdfRenderer: renderer });

    const res = await request(realApp)
      .get(`/api/listings/${listing.listingId}/release-pass/pdf`)
      .set('Cookie', (await createAuth(bidder.userId)).cookie)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const pdf = res.body;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(10_000);
    // Font names are stored as plain text: proves the bundled font was used,
    // not whatever fonts the machine happens to have.
    expect(pdf.toString('latin1')).toMatch(
      /\/FontName\s*\/[A-Z]{6}\+NotoNaskhArabic/,
    );
  }, 60_000);
});
