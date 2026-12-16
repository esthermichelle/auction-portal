import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { AuthProvider, useAuth } from './AuthContext.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

const ADMIN_USER = {
  userId: '1',
  email: 'admin@example.com',
  username: 'admin_user',
  userRole: 'ADMIN',
  accountStatus: 'ACTIVE',
};

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(auth.isLoading)}</span>
      <span data-testid="authenticated">{String(auth.isAuthenticated)}</span>
      <span data-testid="email">{auth.user?.email ?? 'none'}</span>
      <span data-testid="role">{auth.user?.userRole ?? 'none'}</span>
      <span data-testid="defaulted">{String(auth.isDefaulted)}</span>
      <span data-testid="tax-expired">{String(auth.isDealerTaxExpired)}</span>
      <button
        type="button"
        onClick={() =>
          auth.login('admin@example.com', 'Strong Password 2026!').catch(() => {})
        }
      >
        do-login
      </button>
      <button
        type="button"
        onClick={() =>
          auth
            .register({
              email: 'bidder@example.com',
              username: 'bidder_one',
              password: 'Strong Unique Passphrase 2026!',
              bidderType: 'INDIVIDUAL',
              fname: 'Ahmed',
              minit: null,
              lname: 'Hassan',
              nationalId: '28501011234567',
            })
            .catch(() => {})
        }
      >
        do-register
      </button>
      <button type="button" onClick={() => auth.logout()}>
        do-logout
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
}

describe('AuthContext (cookie sessions)', () => {
  beforeEach(() => {
    setCsrfToken(null);
    vi.restoreAllMocks();
  });
  afterEach(() => setCsrfToken(null));

  it('bootstraps from GET /api/auth/me and restores user + CSRF token', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') {
        return jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-bootstrap' });
      }
      return jsonResponse(204, null);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('admin@example.com'));
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/me');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');

    // CSRF restored from /me must be attached to the next unsafe request.
    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    const logoutCall = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/logout');
    expect(logoutCall).toBeTruthy();
    expect(logoutCall[1].method).toBe('POST');
    expect(logoutCall[1].headers.get('X-CSRF-Token')).toBe('csrf-bootstrap');
  });

  it('treats a 401 bootstrap as unauthenticated, not loading forever', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })),
    );

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(screen.getByTestId('authenticated').textContent).toBe('false');
    expect(screen.getByTestId('email').textContent).toBe('none');
  });

  it('applies user and CSRF token returned by login', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'Authentication required' });
      if (url === '/api/auth/login') {
        return jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-login' });
      }
      return jsonResponse(204, null);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    fireEvent.click(screen.getByText('do-login'));
    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('admin@example.com'));

    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    const logoutCall = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/logout');
    expect(logoutCall[1].headers.get('X-CSRF-Token')).toBe('csrf-login');
  });

  it('applies the session returned by registration (no separate login needed)', async () => {
    const bidder = {
      userId: '7',
      email: 'bidder@example.com',
      username: 'bidder_one',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
      bidderType: 'INDIVIDUAL',
      verificationStatus: 'PENDING',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/auth/me') return jsonResponse(401, { error: 'Authentication required' });
        if (url === '/api/auth/register') {
          return jsonResponse(201, { user: bidder, csrfToken: 'csrf-register' });
        }
        return jsonResponse(204, null);
      }),
    );

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    fireEvent.click(screen.getByText('do-register'));
    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('bidder@example.com'));
    expect(screen.getByTestId('role').textContent).toBe('BIDDER');
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
  });

  it('keeps DEFAULTED accounts authenticated (read-only), with dealer tax expiry derived', async () => {
    const defaultedDealer = {
      userId: '9',
      email: 'dealer@example.com',
      username: 'dealer_one',
      userRole: 'BIDDER',
      accountStatus: 'DEFAULTED',
      bidderType: 'DEALER',
      verificationStatus: 'VERIFIED',
      taxCardExpiryDate: '2000-01-01',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) =>
        url === '/api/auth/me'
          ? jsonResponse(200, { user: defaultedDealer, csrfToken: 'csrf-x' })
          : jsonResponse(204, null),
      ),
    );

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('dealer@example.com'));
    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('defaulted').textContent).toBe('true');
    expect(screen.getByTestId('tax-expired').textContent).toBe('true');
  });

  it('calls the real logout endpoint and clears state', async () => {
    const fetchMock = vi.fn(async (url) =>
      url === '/api/auth/me'
        ? jsonResponse(200, { user: ADMIN_USER, csrfToken: 'csrf-1' })
        : jsonResponse(204, null),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('true'));

    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('authenticated').textContent).toBe('false'));
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/logout' && c[1].method === 'POST')).toBe(true);
  });
});
