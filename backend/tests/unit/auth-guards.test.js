import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/errors/AppError.js';
import { requireActiveAccount } from '../../src/middlewares/requireActiveAccount.js';
import { requireRole } from '../../src/middlewares/requireRole.js';
import { requireVerifiedBidder } from '../../src/middlewares/requireVerifiedBidder.js';
import { verifyCsrf } from '../../src/middlewares/verifyCsrf.js';
import { verifyOriginAndContentType } from '../../src/middlewares/verifyOriginAndContentType.js';

function createReq({
  method = 'POST',
  headers = {},
  user = undefined,
  session = undefined,
  corsOrigins = undefined,
} = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );

  return {
    method,
    user,
    session,
    app: corsOrigins ? { locals: { config: { corsOrigins } } } : undefined,
    get(name) {
      return normalized[name.toLowerCase()];
    },
  };
}

describe('requireRole', () => {
  it('allows requests whose user role is in the allowed list', () => {
    const guard = requireRole('ADMIN', 'SELLER');
    const next = vi.fn();

    guard(createReq({ user: { userRole: 'SELLER' } }), {}, next);

    expect(next).toHaveBeenCalledWith();
  });

  it('forwards 403 for disallowed roles and 401 when unauthenticated', () => {
    const guard = requireRole('ADMIN');

    const forbiddenNext = vi.fn();
    guard(createReq({ user: { userRole: 'BIDDER' } }), {}, forbiddenNext);
    expect(forbiddenNext.mock.calls[0][0]).toBeInstanceOf(AppError);
    expect(forbiddenNext.mock.calls[0][0].statusCode).toBe(403);

    const unauthNext = vi.fn();
    guard(createReq(), {}, unauthNext);
    expect(unauthNext.mock.calls[0][0]).toBeInstanceOf(AppError);
    expect(unauthNext.mock.calls[0][0].statusCode).toBe(401);
  });
});

describe('requireActiveAccount', () => {
  it('allows ACTIVE accounts', () => {
    const next = vi.fn();

    requireActiveAccount(
      createReq({ user: { accountStatus: 'ACTIVE' } }),
      {},
      next,
    );

    expect(next).toHaveBeenCalledWith();
  });

  it('forwards 403 for DEFAULTED, SUSPENDED, and BANNED accounts', () => {
    for (const accountStatus of ['DEFAULTED', 'SUSPENDED', 'BANNED']) {
      const next = vi.fn();

      requireActiveAccount(createReq({ user: { accountStatus } }), {}, next);

      expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
      expect(next.mock.calls[0][0].statusCode).toBe(403);
    }
  });

  it('forwards 401 when unauthenticated', () => {
    const next = vi.fn();

    requireActiveAccount(createReq(), {}, next);

    expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
    expect(next.mock.calls[0][0].statusCode).toBe(401);
  });
});

describe('requireVerifiedBidder', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows VERIFIED individual bidders and VERIFIED dealers with unexpired tax cards', () => {
    const indNext = vi.fn();
    requireVerifiedBidder(
      createReq({
        user: {
          userRole: 'BIDDER',
          bidderType: 'INDIVIDUAL',
          verificationStatus: 'VERIFIED',
        },
      }),
      {},
      indNext,
    );
    expect(indNext).toHaveBeenCalledWith();

    for (const expiryDate of ['2026-12-12', '2027-06-30']) {
      const dealerNext = vi.fn();
      requireVerifiedBidder(
        createReq({
          user: {
            userRole: 'BIDDER',
            bidderType: 'DEALER',
            verificationStatus: 'VERIFIED',
            taxCardExpiryDate: expiryDate,
          },
        }),
        {},
        dealerNext,
      );
      expect(dealerNext).toHaveBeenCalledWith();
    }
  });

  it('rejects unauthenticated users, non-bidders, unverified bidders, and expired dealers', () => {
    const unauthNext = vi.fn();
    requireVerifiedBidder(createReq(), {}, unauthNext);
    expect(unauthNext.mock.calls[0][0].statusCode).toBe(401);

    const rejectedUsers = [
      { userRole: 'ADMIN' },
      { userRole: 'SELLER' },
      {
        userRole: 'BIDDER',
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'PENDING',
      },
      {
        userRole: 'BIDDER',
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'REJECTED',
      },
      {
        userRole: 'BIDDER',
        bidderType: 'DEALER',
        verificationStatus: 'EXPIRED',
        taxCardExpiryDate: '2027-01-01',
      },
      {
        userRole: 'BIDDER',
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        taxCardExpiryDate: '2026-12-11',
      },
      {
        userRole: 'BIDDER',
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        taxCardExpiryDate: null,
      },
    ];

    for (const user of rejectedUsers) {
      const next = vi.fn();
      requireVerifiedBidder(createReq({ user }), {}, next);
      expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
      expect(next.mock.calls[0][0].statusCode).toBe(403);
    }
  });
});

describe('verifyCsrf', () => {
  it('allows safe HTTP methods without a CSRF token', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const next = vi.fn();
      verifyCsrf(createReq({ method }), {}, next);
      expect(next).toHaveBeenCalledWith();
    }
  });

  it('allows mutations when X-CSRF-Token matches req.session.csrfToken', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const next = vi.fn();
      verifyCsrf(
        createReq({
          method,
          headers: { 'X-CSRF-Token': 'valid-csrf-token-value' },
          session: { csrfToken: 'valid-csrf-token-value' },
        }),
        {},
        next,
      );
      expect(next).toHaveBeenCalledWith();
    }
  });

  it('rejects mutations with missing, wrong, or mismatched-length CSRF tokens', () => {
    const cases = [
      createReq({ method: 'POST', session: { csrfToken: 'expected' } }),
      createReq({
        method: 'POST',
        headers: { 'X-CSRF-Token': 'wrongval' },
        session: { csrfToken: 'expected' },
      }),
      createReq({
        method: 'DELETE',
        headers: { 'X-CSRF-Token': 'short' },
        session: { csrfToken: 'much-longer-expected-token' },
      }),
      createReq({
        method: 'POST',
        headers: { 'X-CSRF-Token': 'orphan-token' },
      }),
    ];

    for (const req of cases) {
      const next = vi.fn();
      verifyCsrf(req, {}, next);
      expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
      expect(next.mock.calls[0][0].statusCode).toBe(403);
    }
  });
});

describe('verifyOriginAndContentType', () => {
  const allowedOrigins = ['https://auctions.gov.eg', 'http://localhost:5173'];

  it('allows application/json requests with allowlisted or omitted Origin', () => {
    const allowedRequests = [
      createReq({
        corsOrigins: allowedOrigins,
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://auctions.gov.eg',
        },
      }),
      createReq({
        corsOrigins: allowedOrigins,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: 'http://localhost:5173',
        },
      }),
      createReq({
        corsOrigins: allowedOrigins,
        headers: {
          'Content-Type': 'application/json',
        },
      }),
    ];

    for (const req of allowedRequests) {
      const next = vi.fn();
      verifyOriginAndContentType(req, {}, next);
      expect(next).toHaveBeenCalledWith();
    }
  });

  it('rejects non-JSON Content-Type with 415', () => {
    for (const contentType of [
      undefined,
      'application/x-www-form-urlencoded',
      'multipart/form-data; boundary=---123',
      'text/plain',
    ]) {
      const next = vi.fn();
      verifyOriginAndContentType(
        createReq({
          corsOrigins: allowedOrigins,
          headers: contentType ? { 'Content-Type': contentType } : {},
        }),
        {},
        next,
      );
      expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
      expect(next.mock.calls[0][0].statusCode).toBe(415);
    }
  });

  it('rejects Origin: null, blank Origin, and untrusted Origins with 403', () => {
    const blockedRequests = [
      createReq({
        corsOrigins: allowedOrigins,
        headers: {
          'Content-Type': 'application/json',
          Origin: 'null',
        },
      }),
      createReq({
        corsOrigins: allowedOrigins,
        headers: {
          'Content-Type': 'application/json',
          Origin: '   ',
        },
      }),
      createReq({
        corsOrigins: allowedOrigins,
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
      }),
    ];

    for (const req of blockedRequests) {
      const next = vi.fn();
      verifyOriginAndContentType(req, {}, next);
      expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
      expect(next.mock.calls[0][0].statusCode).toBe(403);
    }
  });
});
