import { WebSocketServer } from 'ws';

import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import * as authRepository from '../modules/auth/auth.repository.js';
import {
  canHaveSession,
  getSessionCookieName,
  parseSessionCookie,
  verifySessionSecret,
} from '../modules/auth/session.utils.js';
import { realtimeBus } from './realtime.events.js';

export const REALTIME_PATH = '/ws';
const MAX_SUBSCRIPTIONS_PER_SOCKET = 10;
const HEARTBEAT_INTERVAL_MS = 30_000;
// Sessions the public catalog shows; drafts and pending ones stay private.
const SUBSCRIBABLE_STATUSES = new Set([
  'SCHEDULED',
  'LIVE',
  'SUSPENDED',
  'CLOSED',
  'CANCELLED',
]);
const SESSION_ID_REGEX = /^[1-9]\d{0,18}$/;

class HandshakeError extends Error {
  constructor(statusCode) {
    super(String(statusCode));
    this.statusCode = statusCode;
  }
}

function readCookie(header, name) {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return undefined;
}

/**
 * Optional cookie auth with the same rules as the authenticate middleware:
 * no cookie -> anonymous viewer (null); bad/expired cookie -> 401;
 * SUSPENDED/BANNED -> 403. Read-only, so last_active_at is not touched.
 */
async function resolveUser(req, config) {
  const raw = readCookie(
    req.headers.cookie,
    getSessionCookieName(config.nodeEnv),
  );
  if (raw === undefined) return null;

  const parsed = parseSessionCookie(raw);
  if (!parsed) throw new HandshakeError(401);

  const record = await authRepository.findSessionWithUser(parsed.sessionId, {
    idleTimeoutMinutes: config.sessionIdleTimeoutMinutes,
    writeThrottleIntervalSeconds: 0,
  });
  if (!record || !verifySessionSecret(parsed.secret, record.secretHash)) {
    throw new HandshakeError(401);
  }
  if (record.isAbsoluteExpired || record.isIdleExpired) {
    throw new HandshakeError(401);
  }
  if (!canHaveSession(record.user.accountStatus)) {
    throw new HandshakeError(403);
  }
  return { userId: String(record.user.userId), userRole: record.user.userRole };
}

function rejectUpgrade(socket, statusCode) {
  const reason = { 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found' };
  socket.end(
    `HTTP/1.1 ${statusCode} ${reason[statusCode] ?? 'Internal Server Error'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
}

function send(ws, message) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}

async function findSubscribableSession(sessionId) {
  const { rows } = await pool.query(
    'SELECT session_status FROM auction_session WHERE session_id = $1',
    [sessionId],
  );
  return rows[0] && SUBSCRIBABLE_STATUSES.has(rows[0].session_status);
}

/**
 * Attaches a read-only live-updates WebSocket endpoint at /ws to an HTTP
 * server. Bids and admin actions stay on REST (Zod, CSRF, rate limits);
 * clients subscribe to session rooms and receive `bid:placed` and
 * `session:updated` events published by the services after commit.
 */
export function attachRealtime(
  httpServer,
  { config = env, logger = console } = {},
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map(); // sessionId -> Set<WebSocket>

  function leave(ws, sessionId) {
    const room = rooms.get(sessionId);
    room?.delete(ws);
    if (room?.size === 0) rooms.delete(sessionId);
    ws.subscriptions.delete(sessionId);
  }

  async function handleMessage(ws, data) {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return send(ws, { type: 'error', message: 'Invalid JSON' });
    }
    const { type, sessionId } = message ?? {};
    if (!['subscribe', 'unsubscribe'].includes(type)) {
      return send(ws, { type: 'error', message: 'Unknown message type' });
    }
    if (typeof sessionId !== 'string' || !SESSION_ID_REGEX.test(sessionId)) {
      return send(ws, {
        type: 'error',
        message: 'sessionId must be a positive integer string',
      });
    }

    if (type === 'unsubscribe') {
      leave(ws, sessionId);
      return send(ws, { type: 'unsubscribed', sessionId });
    }
    if (ws.subscriptions.has(sessionId)) {
      return send(ws, { type: 'subscribed', sessionId });
    }
    if (ws.subscriptions.size >= MAX_SUBSCRIPTIONS_PER_SOCKET) {
      return send(ws, {
        type: 'error',
        message: `At most ${MAX_SUBSCRIPTIONS_PER_SOCKET} subscriptions per connection`,
      });
    }
    if (!(await findSubscribableSession(sessionId))) {
      return send(ws, {
        type: 'error',
        sessionId,
        message: 'Auction session not found',
      });
    }
    if (ws.readyState !== ws.OPEN) return undefined;
    ws.subscriptions.add(sessionId);
    if (!rooms.has(sessionId)) rooms.set(sessionId, new Set());
    rooms.get(sessionId).add(ws);
    return send(ws, { type: 'subscribed', sessionId });
  }

  wss.on('connection', (ws, _req, user) => {
    ws.isAlive = true;
    ws.subscriptions = new Set();
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => {
      handleMessage(ws, data).catch((err) => {
        logger.error('[realtime] message handling failed:', err);
        send(ws, { type: 'error', message: 'Internal error' });
      });
    });
    ws.on('close', () => {
      for (const sessionId of [...ws.subscriptions]) leave(ws, sessionId);
    });
    send(ws, { type: 'welcome', user });
  });

  async function onUpgrade(req, socket, head) {
    socket.on('error', () => {});
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname !== REALTIME_PATH) throw new HandshakeError(404);
      // Cross-Site WebSocket Hijacking defense: browsers always send Origin.
      if (!config.corsOrigins.includes(req.headers.origin)) {
        throw new HandshakeError(403);
      }
      const user = await resolveUser(req, config);
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, user);
      });
    } catch (err) {
      if (!(err instanceof HandshakeError)) {
        logger.error('[realtime] handshake failed:', err);
      }
      rejectUpgrade(
        socket,
        err instanceof HandshakeError ? err.statusCode : 500,
      );
    }
  }

  function onEvent(event) {
    const room = rooms.get(event.sessionId);
    if (!room) return;
    const payload = JSON.stringify(event);
    for (const ws of room) {
      if (ws.readyState === ws.OPEN) ws.send(payload);
    }
  }

  // Drops connections that stopped answering pings (e.g. laptop went to sleep).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();

  httpServer.on('upgrade', onUpgrade);
  realtimeBus.on('event', onEvent);

  return {
    wss,
    async close() {
      clearInterval(heartbeat);
      httpServer.off('upgrade', onUpgrade);
      realtimeBus.off('event', onEvent);
      // ws v8 does not end open connections on wss.close(): send a close
      // frame, then terminate anything still open after a second.
      for (const ws of wss.clients) ws.close(1001, 'Server shutting down');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          for (const ws of wss.clients) ws.terminate();
        }, 1000);
        timer.unref();
        wss.close(() => {
          clearTimeout(timer);
          resolve();
        });
        if (wss.clients.size === 0) {
          clearTimeout(timer);
        }
      });
    },
  };
}
