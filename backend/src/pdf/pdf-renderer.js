import puppeteer from 'puppeteer';

import { AppError } from '../errors/AppError.js';

function launchHeadlessShell() {
  return puppeteer.launch({
    headless: 'shell',
    // server.js owns graceful shutdown and closes the browser after HTTP drains.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args: ['--disable-gpu', '--no-first-run', '--font-render-hinting=none'],
  });
}

/**
 * Turns trusted, self-contained HTML into a PDF with headless Chrome.
 *
 * - One browser is launched on first use and reused (about 0.7s to start,
 *   about 0.5s per PDF after that); it is relaunched if it crashes.
 * - At most `maxConcurrent` pages render at once; up to `maxQueued` more
 *   wait, anything beyond that gets 503 instead of piling up.
 * - Pages run with JavaScript off and every network request blocked except
 *   inline data: URLs, so the HTML can't fetch or run anything.
 */
export function createPdfRenderer({
  launch = launchHeadlessShell,
  maxConcurrent = 2,
  maxQueued = 20,
  timeoutMs = 20_000,
  logger = console,
} = {}) {
  let browserPromise = null;
  let active = 0;
  const waiting = [];

  function getBrowser() {
    if (!browserPromise) {
      const pending = Promise.resolve()
        .then(launch)
        .then((browser) => {
          browser.on('disconnected', () => {
            if (browserPromise === pending) {
              browserPromise = null;
            }
          });
          return browser;
        })
        .catch((err) => {
          if (browserPromise === pending) {
            browserPromise = null;
          }
          logger.error(
            '[pdf] could not start headless Chrome (run `npm run setup:pdf` in backend/):',
            err,
          );
          throw new AppError(503, 'PDF generation is not available right now');
        });
      browserPromise = pending;
    }
    return browserPromise;
  }

  async function acquireSlot() {
    if (active < maxConcurrent) {
      active += 1;
      return;
    }
    if (waiting.length >= maxQueued) {
      throw new AppError(503, 'PDF generation is busy, please try again');
    }
    await new Promise((resolve) => {
      waiting.push(resolve);
    });
  }

  function releaseSlot() {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }

  async function render(html) {
    await acquireSlot();
    let page;
    try {
      const browser = await getBrowser();
      page = await browser.newPage();
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        const action = request.url().startsWith('data:')
          ? request.continue()
          : request.abort();
        // Page close or timeout can race with request interception; swallow
        // rejections so they cannot trigger server.js unhandledRejection exit.
        void Promise.resolve(action).catch(() => {});
      });
      await page.setContent(html, { waitUntil: 'load', timeout: timeoutMs });
      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        timeout: timeoutMs,
      });
      return Buffer.from(pdf);
    } finally {
      if (page) await page.close().catch(() => {});
      releaseSlot();
    }
  }

  async function close() {
    const pending = browserPromise;
    browserPromise = null;
    if (!pending) return;
    try {
      const browser = await pending;
      await browser.close();
    } catch {
      // Never started or already gone.
    }
  }

  return { render, close };
}
