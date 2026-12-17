import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { AuthProvider } from '../context/AuthContext.jsx';
import { LoginPage, homeForFrom } from './LoginPage.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

const BIDDER_USER = {
  userId: '7',
  email: 'bidder@example.com',
  username: 'bidder_one',
  userRole: 'BIDDER',
  accountStatus: 'ACTIVE',
};

function renderLogin(loginResponder, initialEntry = '/login', fetchMockOverride) {
  const fetchMock =
    fetchMockOverride ??
    vi.fn(async (url) => {
      if (url === '/api/auth/me') {
        return jsonResponse(401, { error: 'Authentication required' });
      }
      if (url === '/api/auth/login') return loginResponder();
      return jsonResponse(404, { error: 'not found' });
    });
  vi.stubGlobal('fetch', fetchMock);
  const initialEntries =
    initialEntry && typeof initialEntry === 'object' && initialEntry.state
      ? [initialEntry]
      : [initialEntry];
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/bidder" element={<div>Bidder home marker</div>} />
          <Route path="/admin" element={<div>Admin home marker</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  return fetchMock;
}

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText(/^email$/i), {
    target: { value: 'bidder@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: 'Wrong Password 2026!' },
  });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
}

describe('homeForFrom redirect hardening', () => {
  it.each([
    ['/admin/audit-logs', 'ADMIN', '/admin/audit-logs'],
    ['/admin/audit-logs', 'BIDDER', '/bidder'],
    ['/administrator', 'BIDDER', '/administrator'],
    ['//evil.example', 'BIDDER', '/bidder'],
    ['/\\evil.example', 'BIDDER', '/bidder'],
    ['https://evil.example', 'BIDDER', '/bidder'],
    ['/unauthorized', 'BIDDER', '/bidder'],
    ['/login', 'BIDDER', '/bidder'],
    ['/register', 'BIDDER', '/bidder'],
    ['/login?next=/bidder', 'BIDDER', '/bidder'],
    ['/seller/panel', 'BIDDER', '/bidder'],
    ['/bidder?tab=wins#top', 'BIDDER', '/bidder?tab=wins#top'],
    ['', 'BIDDER', '/bidder'],
    [null, 'BIDDER', '/bidder'],
    [undefined, 'ADMIN', '/admin'],
  ])('homeForFrom(%j, %s) = %j', (from, role, expected) => {
    expect(homeForFrom(from, role)).toBe(expected);
  });
});

describe('LoginPage', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('marks email and password as required inputs', async () => {
    renderLogin(() => jsonResponse(401, { error: 'x' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    expect(screen.getByLabelText(/^email$/i).hasAttribute('required')).toBe(true);
    expect(screen.getByLabelText(/^password$/i).hasAttribute('required')).toBe(true);
  });

  it('shows the backend error for wrong credentials without a global unauthorized event', async () => {
    const onUnauthorized = vi.fn();
    window.addEventListener('auth:unauthorized', onUnauthorized);
    renderLogin(() => jsonResponse(401, { error: 'Invalid email or password' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/invalid email or password/i),
    );
    expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy();
    expect(onUnauthorized).not.toHaveBeenCalled();

    window.removeEventListener('auth:unauthorized', onUnauthorized);
  });

  it('navigates to the role home (userRole) after successful login', async () => {
    renderLogin(() => jsonResponse(200, { user: BIDDER_USER, csrfToken: 'csrf-login' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();

    await waitFor(() => expect(screen.getByText('Bidder home marker')).toBeTruthy());
  });

  it('tells the user to wait when login is rate limited (429)', async () => {
    renderLogin(() => jsonResponse(429, { error: 'Too many requests' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/wait a moment/i),
    );
  });

  it('shows a network error message when the request rejects', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    renderLogin(() => jsonResponse(200, {}), '/login', fetchMock);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/failed to fetch|login failed/i),
    );
  });

  it('prevents duplicate submissions while the login request is pending', async () => {
    let resolveLogin;
    const loginPromise = new Promise((resolve) => {
      resolveLogin = resolve;
    });
    const fetchMock = renderLogin(() => loginPromise);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();

    // The submitting state replaces the button label and disables it.
    const busyButton = await waitFor(() => {
      const btn = screen.getByRole('button', { name: /logging in…/i });
      expect(btn).toBeTruthy();
      return btn;
    });
    expect(busyButton.disabled).toBe(true);
    expect(screen.getByLabelText(/^email$/i).disabled).toBe(true);
    expect(screen.getByLabelText(/^password$/i).disabled).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Show password' }).disabled,
    ).toBe(true);

    // Clicking the (disabled) button does not start a second login request.
    fireEvent.click(screen.getByRole('button', { name: /logging in…/i }));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/auth/login').length).toBe(1);
  });

  it('shows the registration notice from location.state', async () => {
    renderLogin(() => jsonResponse(401, { error: 'x' }), {
      pathname: '/login',
      state: { message: 'Account created. Please log in.' },
    });
    await waitFor(() =>
      expect(screen.getByText(/Account created. Please log in./i)).toBeTruthy(),
    );
  });

  it('honors the redirect target when it matches the logged-in role', async () => {
    renderLogin(() => jsonResponse(200, { user: BIDDER_USER, csrfToken: 'csrf-login' }), {
      pathname: '/login',
      state: { from: '/bidder' },
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();
    await waitFor(() => expect(screen.getByText('Bidder home marker')).toBeTruthy());
  });

  it('redirects to the role home when the requested route belongs to another role', async () => {
    const ADMIN = { ...BIDDER_USER, userRole: 'ADMIN', email: 'admin@example.com', username: 'admin_user' };
    renderLogin(() => jsonResponse(200, { user: ADMIN, csrfToken: 'csrf-admin' }), {
      pathname: '/login',
      state: { from: '/bidder' },
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeTruthy(),
    );
    fillAndSubmit();
    await waitFor(() => expect(screen.getByText('Admin home marker')).toBeTruthy());
  });
});
