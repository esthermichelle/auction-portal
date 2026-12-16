import crypto from 'node:crypto';
import { env } from '../../config/env.js';

// DEFAULTED accounts keep a read-only session (mutations are blocked by
// requireActiveAccount); SUSPENDED and BANNED accounts can never hold one.
const SESSION_ELIGIBLE_ACCOUNT_STATUSES = new Set(['ACTIVE', 'DEFAULTED']);

export function canHaveSession(accountStatus) {
  return SESSION_ELIGIBLE_ACCOUNT_STATUSES.has(accountStatus);
}

export function getSessionCookieName(nodeEnv = env.nodeEnv) {
  return nodeEnv === 'production' ? '__Host-sid' : 'sid';
}

export function getSessionCookieOptions(nodeEnv = env.nodeEnv) {
  return {
    httpOnly: true,
    secure: nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
  };
}

export function hashSessionSecret(secret) {
  return crypto.createHash('sha256').update(secret).digest();
}

// Generates an OWASP id.secret opaque session token pair plus a per-session
// CSRF synchronizer token. The cookie carries `<sessionId>.<secret>`, while
// PostgreSQL stores only `sessionId` and the SHA-256 `secretHash` (`Buffer`)
// so a read-only DB leak cannot hijack live sessions.
export function generateSessionTokens() {
  const sessionId = crypto.randomBytes(16).toString('base64url');
  const secret = crypto.randomBytes(24).toString('base64url');
  const secretHash = hashSessionSecret(secret);
  const csrfToken = crypto.randomBytes(32).toString('base64url');

  return {
    sessionId,
    secret,
    secretHash,
    csrfToken,
    cookieValue: `${sessionId}.${secret}`,
  };
}

export function parseSessionCookie(rawValue) {
  if (typeof rawValue !== 'string' || rawValue.length === 0) {
    return null;
  }

  const parts = rawValue.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [sessionId, secret] = parts;
  if (
    !sessionId ||
    !secret ||
    sessionId.trim() !== sessionId ||
    secret.trim() !== secret
  ) {
    return null;
  }

  return { sessionId, secret };
}

export function verifySessionSecret(secret, expectedHash) {
  if (
    typeof secret !== 'string' ||
    secret.length === 0 ||
    !Buffer.isBuffer(expectedHash)
  ) {
    return false;
  }

  // timingSafeEqual throws on mismatched byte lengths, so guard lengths first.
  const computedHash = hashSessionSecret(secret);
  if (computedHash.length !== expectedHash.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedHash, expectedHash);
}

export function timingSafeStringEqual(actual, expected) {
  if (
    typeof actual !== 'string' ||
    typeof expected !== 'string' ||
    actual.length === 0 ||
    expected.length === 0
  ) {
    return false;
  }

  const actualBuf = Buffer.from(actual, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function setSessionCookie(
  res,
  cookieValue,
  { nodeEnv = env.nodeEnv } = {},
) {
  res.cookie(
    getSessionCookieName(nodeEnv),
    cookieValue,
    getSessionCookieOptions(nodeEnv),
  );
}

export function clearSessionCookie(res, { nodeEnv = env.nodeEnv } = {}) {
  res.clearCookie(
    getSessionCookieName(nodeEnv),
    getSessionCookieOptions(nodeEnv),
  );
}
