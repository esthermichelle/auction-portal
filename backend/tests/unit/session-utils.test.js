import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  canHaveSession,
  clearSessionCookie,
  generateSessionTokens,
  getSessionCookieName,
  getSessionCookieOptions,
  hashSessionSecret,
  parseSessionCookie,
  setSessionCookie,
  timingSafeStringEqual,
  verifySessionSecret,
} from '../../src/modules/auth/session.utils.js';

describe('session.utils', () => {
  it('lets only ACTIVE and DEFAULTED accounts have a login session', () => {
    expect(canHaveSession('ACTIVE')).toBe(true);
    expect(canHaveSession('DEFAULTED')).toBe(true);

    for (const status of ['SUSPENDED', 'BANNED', 'UNKNOWN', undefined, null]) {
      expect(canHaveSession(status)).toBe(false);
    }
  });

  it('generates opaque session tokens with SHA-256 secret hash and id.secret cookie format', () => {
    const first = generateSessionTokens();
    const second = generateSessionTokens();

    expect(first.sessionId).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(first.secret).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(first.csrfToken).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(first.cookieValue).toBe(`${first.sessionId}.${first.secret}`);

    expect(Buffer.isBuffer(first.secretHash)).toBe(true);
    expect(first.secretHash).toHaveLength(32);
    expect(
      first.secretHash.equals(
        crypto.createHash('sha256').update(first.secret).digest(),
      ),
    ).toBe(true);

    expect(first.sessionId).not.toBe(second.sessionId);
    expect(first.secret).not.toBe(second.secret);
    expect(first.csrfToken).not.toBe(second.csrfToken);
  });

  it('parses valid id.secret cookies and rejects malformed cookie values', () => {
    expect(parseSessionCookie('abc123.secretXYZ')).toEqual({
      sessionId: 'abc123',
      secret: 'secretXYZ',
    });

    for (const badValue of [
      undefined,
      null,
      123,
      '',
      'nodothere',
      '.onlysecret',
      'onlyid.',
      'a.b.c',
      '   .secret',
      'id.   ',
    ]) {
      expect(parseSessionCookie(badValue)).toBeNull();
    }
  });

  it('verifies session secrets in constant time and handles mismatched lengths safely', () => {
    const { secret, secretHash } = generateSessionTokens();

    expect(verifySessionSecret(secret, secretHash)).toBe(true);
    expect(verifySessionSecret('wrong-secret', secretHash)).toBe(false);
    expect(verifySessionSecret(secret, Buffer.from('short'))).toBe(false);
    expect(verifySessionSecret(secret, 'not-a-buffer')).toBe(false);
    expect(verifySessionSecret('', secretHash)).toBe(false);
    expect(verifySessionSecret(null, secretHash)).toBe(false);

    expect(hashSessionSecret(secret).equals(secretHash)).toBe(true);
  });

  it('compares strings safely with timingSafeStringEqual', () => {
    expect(timingSafeStringEqual('token-123', 'token-123')).toBe(true);
    expect(timingSafeStringEqual('token-123', 'token-124')).toBe(false);
    expect(timingSafeStringEqual('short', 'much-longer-token')).toBe(false);
    expect(timingSafeStringEqual('', '')).toBe(false);
    expect(timingSafeStringEqual(undefined, 'token-123')).toBe(false);
    expect(timingSafeStringEqual('token-123', null)).toBe(false);
  });

  it('returns spec-compliant cookie names and attributes for dev/test vs production', () => {
    expect(getSessionCookieName('development')).toBe('sid');
    expect(getSessionCookieName('test')).toBe('sid');
    expect(getSessionCookieName('production')).toBe('__Host-sid');

    const devOptions = getSessionCookieOptions('development');
    expect(devOptions).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
    expect('domain' in devOptions).toBe(false);
    expect('maxAge' in devOptions).toBe(false);
    expect('expires' in devOptions).toBe(false);

    const prodOptions = getSessionCookieOptions('production');
    expect(prodOptions).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
    expect('domain' in prodOptions).toBe(false);
    expect('maxAge' in prodOptions).toBe(false);
    expect('expires' in prodOptions).toBe(false);
  });

  it('sets and clears session cookies with matching environment attributes', () => {
    const res = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    };

    setSessionCookie(res, 'id.secret', { nodeEnv: 'production' });
    expect(res.cookie).toHaveBeenCalledWith('__Host-sid', 'id.secret', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });

    clearSessionCookie(res, { nodeEnv: 'production' });
    expect(res.clearCookie).toHaveBeenCalledWith('__Host-sid', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
  });
});
