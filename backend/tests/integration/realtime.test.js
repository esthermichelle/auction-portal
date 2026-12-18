import http from 'node:http';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import WebSocket from 'ws';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import * as authRepository from '../../src/modules/auth/auth.repository.js';
import { attachRealtime } from '../../src/realtime/realtime.server.js';
import { placeBid } from '../../src/modules/bids/bids.service.js';
import {
  closeSession,
  openDueSessions,
  resumeAuctionSession,
  suspendAuctionSession,
} from '../../src/modules/sessions/sessions.service.js';

import {
  createLiveAuction,
  createRegisteredBidder,
  insertBid,
} from '../helpers/bids-fixtures.js';
import { resetDatabase } from '../helpers/db.js';
import {
  createAdmin,
  createBidder,
  createListing,
  createLot,
  createSession,
} from '../helpers/factories.js';
import { createAuth } from '../helpers/payments-fixtures.js';

const ORIGIN = env.corsOrigins[0];
const quietLogger = { log() {}, error() {} };

let server;
let realtime;
let baseUrl;
const clients = [];

async function startServer({ logger = quietLogger } = {}) {
  const httpServer = http.createServer(createApp());
  const attached = attachRealtime(httpServer, {
    config: env,
    logger,
  });
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  return {
    httpServer,
    attached,
    url: `ws://127.0.0.1:${httpServer.address().port}`,
  };
}

async function stopServer({ httpServer, attached }) {
  await attached.close();
  await new Promise((resolve) => {
    httpServer.close(resolve);
  });
}

beforeAll(async () => {
  const started = await startServer();
  server = started.httpServer;
  realtime = started.attached;
  baseUrl = started.url;
});

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  for (const ws of clients.splice(0)) ws.terminate();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await stopServer({ httpServer: server, attached: realtime });
  await pool.end();
});

/**
 * Opens a client and resolves with { ws, welcome }, or rejects with the HTTP
 * status the server answered the upgrade with.
 */
function connect({
  origin = ORIGIN,
  cookie,
  path = '/ws',
  url = baseUrl,
} = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (origin) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    const ws = new WebSocket(`${url}${path}`, { headers });
    clients.push(ws);

    const inbox = [];
    const waiters = [];
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      const waiter = waiters.shift();
      if (waiter) waiter(message);
      else inbox.push(message);
    });
    // Next message, or null if none arrives within `timeoutMs`.
    ws.next = (timeoutMs = 2000) =>
      new Promise((resolve) => {
        if (inbox.length) return resolve(inbox.shift());
        const waiter = (message) => {
          clearTimeout(timer);
          resolve(message);
        };
        const timer = setTimeout(() => {
          waiters.splice(waiters.indexOf(waiter), 1);
          resolve(null);
        }, timeoutMs);
        return waiters.push(waiter);
      });
    ws.request = (message) => {
      ws.send(typeof message === 'string' ? message : JSON.stringify(message));
      return ws.next();
    };

    ws.once('unexpected-response', (_req, res) => {
      reject(
        Object.assign(new Error('upgrade rejected'), {
          statusCode: res.statusCode,
        }),
      );
    });
    ws.once('error', reject);
    ws.once('open', async () => {
      resolve({ ws, welcome: await ws.next() });
    });
  });
}

async function liveAuctionWithBidder() {
  const auction = await createLiveAuction();
  const bidder = await createRegisteredBidder(auction.sessionId);
  return { ...auction, bidder };
}

describe('WebSocket handshake', () => {
  it('lets anonymous viewers connect read-only', async () => {
    const { welcome } = await connect();
    expect(welcome).toEqual({ type: 'welcome', user: null });
  });

  it('identifies a logged-in user from the session cookie', async () => {
    const bidder = await createBidder();
    const auth = await createAuth(bidder.userId);

    const { welcome } = await connect({ cookie: auth.cookie });

    expect(welcome).toEqual({
      type: 'welcome',
      user: { userId: String(bidder.userId), userRole: 'BIDDER' },
    });
  });

  it('rejects untrusted or missing Origin with 403 (cross-site hijacking)', async () => {
    await expect(
      connect({ origin: 'https://evil.example' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(connect({ origin: null })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('rejects other paths with 404', async () => {
    await expect(connect({ path: '/socket' })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('rejects malformed, tampered and expired cookies with 401', async () => {
    const bidder = await createBidder();
    const auth = await createAuth(bidder.userId);
    const [name, value] = auth.cookie.split('=');
    const tampered = `${name}=${value.slice(0, -2)}${value.endsWith('aa') ? 'bb' : 'aa'}`;

    await expect(connect({ cookie: `${name}=garbage` })).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(connect({ cookie: tampered })).rejects.toMatchObject({
      statusCode: 401,
    });

    await pool.query(
      `UPDATE user_sessions SET created_at = now() - INTERVAL '10 hours',
         expires_at = now() - INTERVAL '1 minute' WHERE session_id = $1`,
      [auth.sessionId],
    );
    await expect(connect({ cookie: auth.cookie })).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('rejects SUSPENDED and BANNED accounts with 403 but allows DEFAULTED (read-only)', async () => {
    for (const accountStatus of ['SUSPENDED', 'BANNED']) {
      const user = await createBidder({ accountStatus });
      const auth = await createAuth(user.userId);
      await expect(connect({ cookie: auth.cookie })).rejects.toMatchObject({
        statusCode: 403,
      });
    }
    const defaulted = await createBidder({ accountStatus: 'DEFAULTED' });
    const { welcome } = await connect({
      cookie: (await createAuth(defaulted.userId)).cookie,
    });
    expect(welcome.user.userId).toBe(String(defaulted.userId));
  });
});

describe('subscriptions', () => {
  it('subscribes to a public session and refuses drafts and unknown sessions', async () => {
    const { sessionId } = await createLiveAuction();
    const draft = await createSession({
      sessionStatus: 'DRAFT',
      sessionType: 'SINGLE_VEHICLES',
    });
    const { ws } = await connect();

    expect(
      await ws.request({ type: 'subscribe', sessionId: String(sessionId) }),
    ).toEqual({
      type: 'subscribed',
      sessionId: String(sessionId),
    });
    expect(
      await ws.request({
        type: 'subscribe',
        sessionId: String(draft.sessionId),
      }),
    ).toMatchObject({
      type: 'error',
      message: 'Auction session not found',
    });
    expect(
      await ws.request({ type: 'subscribe', sessionId: '999999999' }),
    ).toMatchObject({
      type: 'error',
      message: 'Auction session not found',
    });
  });

  it('answers bad messages with an error and keeps the connection open', async () => {
    const { ws } = await connect();

    expect(await ws.request('not json')).toEqual({
      type: 'error',
      message: 'Invalid JSON',
    });
    expect(await ws.request({ type: 'bid', sessionId: '1' })).toEqual({
      type: 'error',
      message: 'Unknown message type',
    });
    expect(await ws.request({ type: 'subscribe', sessionId: 5 })).toMatchObject(
      { type: 'error' },
    );
    expect(
      await ws.request({ type: 'subscribe', sessionId: '-1' }),
    ).toMatchObject({ type: 'error' });
    expect(
      await ws.request({
        type: 'subscribe',
        sessionId: '9999999999999999999',
      }),
    ).toEqual({
      type: 'error',
      message: 'sessionId must be a positive integer string',
    });
    expect(
      await ws.request({
        type: 'subscribe',
        sessionId: '9223372036854775808',
      }),
    ).toEqual({
      type: 'error',
      message: 'sessionId must be a positive integer string',
    });
    expect(
      await ws.request({
        type: 'subscribe',
        sessionId: '9223372036854775807',
      }),
    ).toEqual({
      type: 'error',
      sessionId: '9223372036854775807',
      message: 'Auction session not found',
    });
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it('closes sockets exceeding the 1 KB payload limit without crashing the server', async () => {
    const logger = { log: vi.fn(), error: vi.fn() };
    const own = await startServer({ logger });
    try {
      const { ws } = await connect({ url: own.url });
      const closed = new Promise((resolve) => {
        ws.once('close', (code) => resolve(code));
      });

      ws.send('x'.repeat(1025));

      expect(await closed).toBe(1009);
      expect(logger.error).toHaveBeenCalled();

      // Server remains healthy for subsequent clients.
      const { welcome } = await connect({ url: own.url });
      expect(welcome).toEqual({ type: 'welcome', user: null });
    } finally {
      await stopServer(own);
    }
  });

  it('enforces the 10-subscription cap when subscribe frames arrive in a single burst', async () => {
    const ids = [];
    for (let i = 0; i < 15; i += 1) {
      ids.push(
        String(
          (
            await createSession({
              sessionStatus: 'SCHEDULED',
              sessionType: 'SINGLE_VEHICLES',
            })
          ).sessionId,
        ),
      );
    }
    const { ws } = await connect();

    for (const sessionId of ids) {
      ws.send(JSON.stringify({ type: 'subscribe', sessionId }));
    }

    const replies = [];
    for (let i = 0; i < ids.length; i += 1) {
      replies.push(await ws.next());
    }

    expect(replies.filter((m) => m?.type === 'subscribed')).toHaveLength(10);
    expect(
      replies.filter(
        (m) =>
          m?.type === 'error' &&
          m.message === 'At most 10 subscriptions per connection',
      ),
    ).toHaveLength(5);
  });

  it('processes subscribe followed immediately by unsubscribe in arrival order', async () => {
    const auction = await liveAuctionWithBidder();
    const sessionId = String(auction.sessionId);
    const { ws } = await connect();

    ws.send(JSON.stringify({ type: 'subscribe', sessionId }));
    ws.send(JSON.stringify({ type: 'unsubscribe', sessionId }));

    const first = await ws.next();
    const second = await ws.next();
    expect([first, second]).toEqual([
      { type: 'subscribed', sessionId },
      { type: 'unsubscribed', sessionId },
    ]);

    await insertBid(auction.bidder.userId, auction.listingId, '10000.00');
    expect(await ws.next(300)).toBeNull();
  });

  it('rejects excess frames when a socket overflows its pending message queue', async () => {
    const { ws } = await connect();

    for (let i = 0; i < 50; i += 1) {
      ws.send(
        JSON.stringify({ type: 'subscribe', sessionId: String(900000 + i) }),
      );
    }

    const replies = [];
    for (let i = 0; i < 50; i += 1) {
      replies.push(await ws.next());
    }

    expect(
      replies.some(
        (m) => m?.type === 'error' && m.message === 'Too many pending messages',
      ),
    ).toBe(true);
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it('caps subscriptions at 10 per connection', async () => {
    const ids = [];
    for (let i = 0; i < 11; i += 1) {
      ids.push(
        String(
          (
            await createSession({
              sessionStatus: 'SCHEDULED',
              sessionType: 'SINGLE_VEHICLES',
            })
          ).sessionId,
        ),
      );
    }
    const { ws } = await connect();
    for (const sessionId of ids.slice(0, 10)) {
      expect((await ws.request({ type: 'subscribe', sessionId })).type).toBe(
        'subscribed',
      );
    }

    expect(await ws.request({ type: 'subscribe', sessionId: ids[10] })).toEqual(
      {
        type: 'error',
        message: 'At most 10 subscriptions per connection',
      },
    );
  });
});

describe('live events', () => {
  it('broadcasts an anonymized bid:placed only to that session’s subscribers', async () => {
    const auction = await liveAuctionWithBidder();
    const other = await createLiveAuction();
    const { ws: watcher } = await connect();
    const { ws: otherWatcher } = await connect();
    await watcher.request({
      type: 'subscribe',
      sessionId: String(auction.sessionId),
    });
    await otherWatcher.request({
      type: 'subscribe',
      sessionId: String(other.sessionId),
    });

    const bid = await insertBid(
      auction.bidder.userId,
      auction.listingId,
      '10000.00',
    );

    const event = await watcher.next();
    expect(event).toEqual({
      type: 'bid:placed',
      sessionId: String(auction.sessionId),
      listingId: String(auction.listingId),
      bidId: String(bid.bidId),
      bidAmount: '10000.00',
      minimumNextBid: '10500.00',
      bidTimestamp: new Date(bid.bidTimestamp).toISOString(),
    });
    expect(event).not.toHaveProperty('bidderId');
    expect(await otherWatcher.next(300)).toBeNull();
  });

  it('computes minimumNextBid in SQL with exact decimal precision on bid:placed', async () => {
    const auction = await createLiveAuction({
      listing: { startingPrice: '10000.25', minBidIncrement: '0.75' },
    });
    const bidder = await createRegisteredBidder(auction.sessionId);
    const { ws } = await connect();
    await ws.request({
      type: 'subscribe',
      sessionId: String(auction.sessionId),
    });

    await insertBid(bidder.userId, auction.listingId, '10000.25');
    expect(await ws.next()).toMatchObject({
      type: 'bid:placed',
      bidAmount: '10000.25',
      minimumNextBid: '10001.00',
    });

    await insertBid(bidder.userId, auction.listingId, '10002');
    expect(await ws.next()).toMatchObject({
      type: 'bid:placed',
      bidAmount: '10002.00',
      minimumNextBid: '10002.75',
    });
  });

  it('isolates a failing subscriber socket so other subscribers still receive broadcasts', async () => {
    const auction = await liveAuctionWithBidder();
    const sessionId = String(auction.sessionId);

    const beforeFirst = new Set(realtime.wss.clients);
    const { ws: failingClient } = await connect();
    const failingServerWs = [...realtime.wss.clients].find(
      (s) => !beforeFirst.has(s),
    );
    await failingClient.request({ type: 'subscribe', sessionId });

    const { ws: healthyClient } = await connect();
    await healthyClient.request({ type: 'subscribe', sessionId });

    vi.spyOn(failingServerWs, 'send').mockImplementation(() => {
      throw new Error('broken socket');
    });

    await insertBid(auction.bidder.userId, auction.listingId, '10000.00');

    expect(await healthyClient.next()).toMatchObject({
      type: 'bid:placed',
      bidAmount: '10000.00',
      minimumNextBid: '10500.00',
    });
  });

  it('terminates a stalled subscriber whose bufferedAmount exceeds the backpressure cap', async () => {
    const auction = await liveAuctionWithBidder();
    const sessionId = String(auction.sessionId);

    const beforeStalled = new Set(realtime.wss.clients);
    const { ws: stalledClient } = await connect();
    const stalledServerWs = [...realtime.wss.clients].find(
      (s) => !beforeStalled.has(s),
    );
    await stalledClient.request({ type: 'subscribe', sessionId });

    const { ws: healthyClient } = await connect();
    await healthyClient.request({ type: 'subscribe', sessionId });

    Object.defineProperty(stalledServerWs, 'bufferedAmount', {
      value: 128 * 1024,
      configurable: true,
    });
    const stalledClosed = new Promise((resolve) => {
      stalledClient.once('close', (code) => resolve(code));
    });

    await insertBid(auction.bidder.userId, auction.listingId, '10000.00');

    expect(await healthyClient.next()).toMatchObject({
      type: 'bid:placed',
      bidAmount: '10000.00',
    });
    expect(await stalledClosed).toBe(1006);
  });

  it('sends nothing for a rejected bid', async () => {
    const auction = await liveAuctionWithBidder();
    const { ws } = await connect();
    await ws.request({
      type: 'subscribe',
      sessionId: String(auction.sessionId),
    });

    await expect(
      placeBid(auction.bidder.userId, auction.listingId, { bidAmount: '1.00' }),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(await ws.next(300)).toBeNull();
  });

  it('stops sending after unsubscribe', async () => {
    const auction = await liveAuctionWithBidder();
    const { ws } = await connect();
    await ws.request({
      type: 'subscribe',
      sessionId: String(auction.sessionId),
    });

    expect(
      await ws.request({
        type: 'unsubscribe',
        sessionId: String(auction.sessionId),
      }),
    ).toEqual({
      type: 'unsubscribed',
      sessionId: String(auction.sessionId),
    });
    await insertBid(auction.bidder.userId, auction.listingId, '10000.00');

    expect(await ws.next(300)).toBeNull();
  });

  it('broadcasts session:updated for admin suspend/resume and the system close', async () => {
    const auction = await liveAuctionWithBidder();
    const admin = await createAdmin();
    const { ws } = await connect();
    await ws.request({
      type: 'subscribe',
      sessionId: String(auction.sessionId),
    });

    await suspendAuctionSession(
      admin.userId,
      auction.sessionId,
      'Network incident',
    );
    expect(await ws.next()).toMatchObject({
      type: 'session:updated',
      sessionId: String(auction.sessionId),
      sessionStatus: 'SUSPENDED',
      endTime: expect.any(String),
    });

    await resumeAuctionSession(admin.userId, auction.sessionId, {});
    expect(await ws.next()).toMatchObject({ sessionStatus: 'LIVE' });

    await pool.query(
      `UPDATE auction_session SET end_time = clock_timestamp() - INTERVAL '1 second'
       WHERE session_id = $1`,
      [auction.sessionId],
    );
    await closeSession(auction.sessionId);
    expect(await ws.next()).toMatchObject({ sessionStatus: 'CLOSED' });
  });

  it('broadcasts session:updated LIVE when the system opens a scheduled session', async () => {
    const { sessionId } = await createSession({
      sessionStatus: 'SCHEDULED',
      sessionType: 'SINGLE_VEHICLES',
    });
    const {
      rows: [{ end_time: expectedEndTime }],
    } = await pool.query(
      `UPDATE auction_session SET start_time = now() - INTERVAL '1 minute',
         end_time = now() + INTERVAL '1 hour' WHERE session_id = $1
       RETURNING end_time`,
      [sessionId],
    );
    const lot = await createLot({ lotStatus: 'LISTED' });
    await createListing({
      sessionId,
      lotId: lot.lotId,
      listingStatus: 'SCHEDULED',
    });
    const { ws } = await connect();
    await ws.request({ type: 'subscribe', sessionId: String(sessionId) });

    await openDueSessions();

    expect(await ws.next()).toEqual({
      type: 'session:updated',
      sessionId: String(sessionId),
      sessionStatus: 'LIVE',
      endTime: expectedEndTime.toISOString(),
    });
  });
});

describe('shutdown', () => {
  it('close() ends open connections with 1001 and stops accepting new ones', async () => {
    const own = await startServer();
    const { ws } = await connect({ url: own.url });
    const closed = new Promise((resolve) => {
      ws.once('close', (code) => resolve(code));
    });

    await stopServer(own);

    expect(await closed).toBe(1001);
  });

  it('rejects an in-flight handshake with 503 if close() runs while resolving auth', async () => {
    const own = await startServer();
    const bidder = await createBidder();
    const auth = await createAuth(bidder.userId);

    const realFindSessionWithUser = authRepository.findSessionWithUser;
    let notifyStarted;
    let releaseLookup;
    const lookupStarted = new Promise((resolve) => {
      notifyStarted = resolve;
    });
    const lookupGate = new Promise((resolve) => {
      releaseLookup = resolve;
    });

    vi.spyOn(authRepository, 'findSessionWithUser').mockImplementation(
      async (...args) => {
        const result = await realFindSessionWithUser(...args);
        notifyStarted();
        await lookupGate;
        return result;
      },
    );

    try {
      const pendingConnect = connect({ url: own.url, cookie: auth.cookie });
      await lookupStarted;
      await own.attached.close();
      releaseLookup();

      await expect(pendingConnect).rejects.toMatchObject({ statusCode: 503 });
      expect(own.attached.wss.clients.size).toBe(0);
    } finally {
      releaseLookup?.();
      await new Promise((resolve) => {
        own.httpServer.close(resolve);
      });
    }
  });
});
