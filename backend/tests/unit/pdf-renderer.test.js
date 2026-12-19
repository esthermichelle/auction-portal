import { EventEmitter } from 'node:events';
import puppeteer from 'puppeteer';
import { describe, expect, it, vi } from 'vitest';

import { createPdfRenderer } from '../../src/pdf/pdf-renderer.js';

const quiet = { error: vi.fn() };

function fakeBrowser({ pdf = async () => Buffer.from('%PDF-fake') } = {}) {
  const browser = new EventEmitter();
  browser.pages = [];
  browser.close = vi.fn(async () => {});
  browser.newPage = vi.fn(async () => {
    const page = new EventEmitter();
    page.setJavaScriptEnabled = vi.fn(async () => {});
    page.setRequestInterception = vi.fn(async () => {});
    page.setContent = vi.fn(async () => {});
    page.pdf = vi.fn(pdf);
    page.close = vi.fn(async () => {});
    browser.pages.push(page);
    return page;
  });
  return browser;
}

describe('createPdfRenderer', () => {
  it('launches one browser lazily, renders with JavaScript off and reuses the browser', async () => {
    const browser = fakeBrowser();
    const launch = vi.fn(async () => browser);
    const renderer = createPdfRenderer({ launch, logger: quiet });
    expect(launch).not.toHaveBeenCalled();

    const first = await renderer.render('<p>1</p>');
    await renderer.render('<p>2</p>');

    expect(first.toString()).toBe('%PDF-fake');
    expect(launch).toHaveBeenCalledTimes(1);
    expect(browser.pages[0].setJavaScriptEnabled).toHaveBeenCalledWith(false);
    expect(browser.pages[0].setContent).toHaveBeenCalledWith(
      '<p>1</p>',
      expect.any(Object),
    );
    expect(
      browser.pages.every((page) => page.close.mock.calls.length === 1),
    ).toBe(true);
  });

  it('lets only inline data: requests through', async () => {
    const browser = fakeBrowser();
    const renderer = createPdfRenderer({
      launch: async () => browser,
      logger: quiet,
    });
    await renderer.render('<p></p>');
    const page = browser.pages[0];

    const request = (url) => ({
      url: () => url,
      continue: vi.fn(),
      abort: vi.fn(),
    });
    const font = request('data:font/ttf;base64,AAEA');
    const remote = request('https://evil.example/x.png');
    const file = request('file:///etc/passwd');
    for (const r of [font, remote, file]) page.emit('request', r);

    expect(page.setRequestInterception).toHaveBeenCalledWith(true);
    expect(font.continue).toHaveBeenCalled();
    expect(remote.abort).toHaveBeenCalled();
    expect(file.abort).toHaveBeenCalled();
  });

  it('answers 503 when Chrome cannot start, and retries on the next call', async () => {
    const logger = { error: vi.fn() };
    const launch = vi
      .fn()
      .mockRejectedValueOnce(new Error('Could not find Chrome'))
      .mockResolvedValueOnce(fakeBrowser());
    const renderer = createPdfRenderer({ launch, logger });

    await expect(renderer.render('<p></p>')).rejects.toMatchObject({
      statusCode: 503,
      message: 'PDF generation is not available right now',
    });
    expect(logger.error.mock.calls[0][0]).toMatch(/npm run setup:pdf/);

    await expect(renderer.render('<p></p>')).resolves.toBeInstanceOf(Buffer);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('relaunches after the browser disconnects', async () => {
    const first = fakeBrowser();
    const launch = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(fakeBrowser());
    const renderer = createPdfRenderer({ launch, logger: quiet });
    await renderer.render('<p></p>');

    first.emit('disconnected');
    await renderer.render('<p></p>');

    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('closes the page even when rendering fails and frees the slot', async () => {
    let fail = true;
    const browser = fakeBrowser({
      pdf: async () => {
        if (fail) throw new Error('boom');
        return Buffer.from('%PDF-ok');
      },
    });
    const renderer = createPdfRenderer({
      launch: async () => browser,
      maxConcurrent: 1,
      maxQueued: 0,
      logger: quiet,
    });

    await expect(renderer.render('<p></p>')).rejects.toThrow('boom');
    fail = false;

    await expect(renderer.render('<p></p>')).resolves.toBeInstanceOf(Buffer);
    expect(browser.pages[0].close).toHaveBeenCalled();
  });

  it('queues renders beyond the limit and rejects with 503 when the queue is full', async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const browser = fakeBrowser({
      pdf: async () => {
        await gate;
        return Buffer.from('%PDF');
      },
    });
    const renderer = createPdfRenderer({
      launch: async () => browser,
      maxConcurrent: 1,
      maxQueued: 1,
      logger: quiet,
    });

    const running = renderer.render('<p>1</p>');
    const queued = renderer.render('<p>2</p>');
    await expect(renderer.render('<p>3</p>')).rejects.toMatchObject({
      statusCode: 503,
      message: 'PDF generation is busy, please try again',
    });

    release();
    await expect(Promise.all([running, queued])).resolves.toHaveLength(2);
    expect(browser.pages).toHaveLength(2);
  });

  it('close() closes a started browser and is safe when none started', async () => {
    const browser = fakeBrowser();
    const renderer = createPdfRenderer({
      launch: async () => browser,
      logger: quiet,
    });
    await renderer.close();
    expect(browser.close).not.toHaveBeenCalled();

    await renderer.render('<p></p>');
    await renderer.close();

    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it('disables Puppeteer process signal handlers so server.js owns shutdown', async () => {
    const launchSpy = vi
      .spyOn(puppeteer, 'launch')
      .mockResolvedValueOnce(fakeBrowser());
    try {
      const renderer = createPdfRenderer({ logger: quiet });
      await renderer.render('<p></p>');

      expect(launchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          headless: 'shell',
          handleSIGINT: false,
          handleSIGTERM: false,
          handleSIGHUP: false,
        }),
      );
    } finally {
      launchSpy.mockRestore();
    }
  });

  it('swallows rejections from request.continue() and request.abort()', async () => {
    const browser = fakeBrowser();
    const renderer = createPdfRenderer({
      launch: async () => browser,
      logger: quiet,
    });
    await renderer.render('<p></p>');
    const page = browser.pages[0];

    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    // Plain functions (not vi.fn) because Vitest spies attach their own handler
    // to returned promises to track settledResults, which would hide unhandled rejections.
    let continued = 0;
    let aborted = 0;
    try {
      page.emit('request', {
        url: () => 'data:font/ttf;base64,AAEA',
        continue: () => {
          continued += 1;
          return Promise.reject(new Error('Target closed'));
        },
        abort: () => {},
      });
      page.emit('request', {
        url: () => 'https://evil.example/x.png',
        continue: () => {},
        abort: () => {
          aborted += 1;
          return Promise.reject(new Error('Target closed'));
        },
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(continued).toBe(1);
      expect(aborted).toBe(1);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('ignores a stale disconnected event from a previously closed browser', async () => {
    const first = fakeBrowser();
    const second = fakeBrowser();
    const launch = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const renderer = createPdfRenderer({ launch, logger: quiet });

    await renderer.render('<p>1</p>');
    await renderer.close();
    await renderer.render('<p>2</p>');

    // Simulate the closed browser emitting 'disconnected' after a new browser launched.
    first.emit('disconnected');
    await renderer.render('<p>3</p>');

    expect(launch).toHaveBeenCalledTimes(2);
    expect(second.pages).toHaveLength(2);
  });
});
