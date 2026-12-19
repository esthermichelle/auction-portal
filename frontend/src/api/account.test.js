import { afterEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from './client.js';
import {
  changeMyPassword,
  fetchMyProfile,
  isFutureUtcCalendarDate,
  logoutAllSessions,
  resubmitBidderVerification,
  validatePasswordChange,
} from './account.js';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe('account API adapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setCsrfToken(null);
  });

  it('loads the wrapped profile from GET /api/users/me', async () => {
    const profile = { userId: '7', userRole: 'BIDDER', defaultReason: 'Missed installment' };
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ user: profile })));

    await expect(fetchMyProfile()).resolves.toEqual(profile);
    expect(fetch).toHaveBeenCalledWith('/api/users/me', expect.objectContaining({ method: 'GET' }));
  });

  it('sends the strict Individual verification body and excludes extra fields', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ user: { verificationStatus: 'PENDING' } }));
    vi.stubGlobal('fetch', fetchMock);

    await resubmitBidderVerification({
      bidderType: 'INDIVIDUAL', fname: 'A', minit: '', lname: 'B', nationalId: '12345678901234', companyName: 'ignored',
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      bidderType: 'INDIVIDUAL', fname: 'A', minit: null, lname: 'B', nationalId: '12345678901234',
    });
  });

  it('sends the strict Dealer verification body', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ user: { verificationStatus: 'PENDING' } }));
    vi.stubGlobal('fetch', fetchMock);

    await resubmitBidderVerification({
      bidderType: 'DEALER', companyName: 'Co', commercialRegisterNo: 'CR1', taxRegisterNo: 'TR1',
      taxCardExpiryDate: '2028-01-01', fname: 'ignored',
    });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/users/me/verification');
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      bidderType: 'DEALER', companyName: 'Co', commercialRegisterNo: 'CR1', taxRegisterNo: 'TR1', taxCardExpiryDate: '2028-01-01',
    });
  });

  it('sends password values verbatim and refreshes the in-memory CSRF token', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ message: 'Password updated', csrfToken: 'next-csrf' }));
    vi.stubGlobal('fetch', fetchMock);
    setCsrfToken('old-csrf');

    await changeMyPassword({ currentPassword: ' current pass ', newPassword: ' 12345678901 ' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/change-password');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      currentPassword: ' current pass ', newPassword: ' 12345678901 ',
    });
    expect(fetchMock.mock.calls[0][1].headers.get('X-CSRF-Token')).toBe('old-csrf');
    const { getCsrfToken } = await import('./client.js');
    expect(getCsrfToken()).toBe('next-csrf');
  });

  it('posts logout-all without a body and handles its 204 response', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 204, json: async () => null }));
    vi.stubGlobal('fetch', fetchMock);
    setCsrfToken('csrf');

    await expect(logoutAllSessions()).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/logout-all');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
    expect(fetchMock.mock.calls[0][1].headers.get('X-CSRF-Token')).toBe('csrf');
  });
});

describe('account validation helpers', () => {
  const now = new Date('2026-12-18T20:00:00.000Z');

  it('accepts only real future UTC calendar dates', () => {
    expect(isFutureUtcCalendarDate('2026-12-19', now)).toBe(true);
    expect(isFutureUtcCalendarDate('2026-12-18', now)).toBe(false);
    expect(isFutureUtcCalendarDate('2026-12-17', now)).toBe(false);
    expect(isFutureUtcCalendarDate('2026/12/19', now)).toBe(false);
    expect(isFutureUtcCalendarDate('2027-02-30', now)).toBe(false);
  });

  it('enforces password length without trimming whitespace', () => {
    expect(validatePasswordChange('current', 'x'.repeat(11))).toMatch(/12 and 128/);
    expect(validatePasswordChange('current', 'x'.repeat(12))).toBe('');
    expect(validatePasswordChange('current', `${'x'.repeat(126)}  `)).toBe('');
    expect(validatePasswordChange('current', 'x'.repeat(129))).toMatch(/12 and 128/);
    expect(validatePasswordChange('  ', ` ${'x'.repeat(10)} `)).toBe('');
  });
});
