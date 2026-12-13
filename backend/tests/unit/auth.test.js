import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { env, resolveJwtSecret } from '../../src/config/env.js';
import { authenticate, requireRole } from '../../src/middlewares/auth.js';

function runAuthenticate(token) {
  const req = {
    get(name) {
      return name === 'Authorization' && token ? `Bearer ${token}` : undefined;
    },
  };
  let nextError;
  authenticate(req, {}, (err) => {
    nextError = err;
  });
  return { req, nextError };
}

function sign(payload, secret = env.jwtSecret, options) {
  return jwt.sign(payload, secret, options);
}

describe('authenticate middleware', () => {
  it('passes a valid HS256 token and normalises the role', () => {
    const token = sign({ user_id: 7, role: 'seller' });
    const { req, nextError } = runAuthenticate(token);

    expect(nextError).toBeUndefined();
    expect(req.user).toEqual({ userId: 7, user_id: 7, role: 'SELLER' });
  });

  it('rejects a token signed with a different secret with 401', () => {
    const token = sign({ user_id: 7, role: 'ADMIN' }, 'a-different-secret');
    const { nextError } = runAuthenticate(token);

    expect(nextError?.statusCode).toBe(401);
  });

  it('rejects an HS512 token with 401 (algorithm is pinned to HS256)', () => {
    const token = sign({ user_id: 7, role: 'ADMIN' }, env.jwtSecret, {
      algorithm: 'HS512',
    });
    const { nextError } = runAuthenticate(token);

    expect(nextError?.statusCode).toBe(401);
  });

  it('rejects an expired token with 401', () => {
    const token = sign({
      user_id: 7,
      role: 'ADMIN',
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    const { nextError } = runAuthenticate(token);

    expect(nextError?.statusCode).toBe(401);
  });

  it('rejects a token with no role with 401', () => {
    const token = sign({ user_id: 7 });
    const { nextError } = runAuthenticate(token);

    expect(nextError?.statusCode).toBe(401);
  });

  it('rejects a missing Authorization header with 401', () => {
    const { nextError } = runAuthenticate(undefined);

    expect(nextError?.statusCode).toBe(401);
  });
});

describe('requireRole middleware', () => {
  it('returns 403 for the wrong role', () => {
    const req = { user: { userId: 7, role: 'BIDDER' } };
    let nextError;
    requireRole('ADMIN')(req, {}, (err) => {
      nextError = err;
    });

    expect(nextError?.statusCode).toBe(403);
  });

  it('passes for an allowed role (case-insensitive)', () => {
    const req = { user: { userId: 7, role: 'SELLER' } };
    let nextError;
    requireRole('seller', 'admin')(req, {}, (err) => {
      nextError = err;
    });

    expect(nextError).toBeUndefined();
  });

  it('returns 401 when there is no authenticated user', () => {
    let nextError;
    requireRole('ADMIN')({}, {}, (err) => {
      nextError = err;
    });

    expect(nextError?.statusCode).toBe(401);
  });
});

describe('resolveJwtSecret', () => {
  it('uses the .env.test.example value by default in test', () => {
    expect(resolveJwtSecret('test', undefined)).toBe('test-jwt-secret');
    expect(resolveJwtSecret('test', 'custom-test-secret')).toBe(
      'custom-test-secret',
    );
  });

  it('requires JWT_SECRET in development', () => {
    expect(() => resolveJwtSecret('development', undefined)).toThrow(
      /JWT_SECRET is required/,
    );
    expect(() => resolveJwtSecret('development', '   ')).toThrow(
      /JWT_SECRET is required/,
    );
    expect(resolveJwtSecret('development', 'dev-secret')).toBe('dev-secret');
  });

  it('requires JWT_SECRET in production', () => {
    expect(() => resolveJwtSecret('production', undefined)).toThrow(
      /JWT_SECRET is required/,
    );
  });

  it('rejects the placeholder secret in production', () => {
    expect(() =>
      resolveJwtSecret('production', 'change-me-to-a-long-random-secret'),
    ).toThrow(/placeholder/);
  });

  it('rejects a secret shorter than 32 characters in production', () => {
    expect(() => resolveJwtSecret('production', 'too-short-secret')).toThrow(
      /at least 32 characters/,
    );
  });

  it('accepts a long secret in production', () => {
    const secret = 'a-very-long-production-secret-value-1234567890';
    expect(resolveJwtSecret('production', secret)).toBe(secret);
  });
});
