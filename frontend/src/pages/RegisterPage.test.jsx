import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { AuthProvider } from '../context/AuthContext.jsx';
import { buildRegistrationPayload, RegisterPage, validateRegistration } from './RegisterPage.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

function futureDateOnly(days = 365) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

const BIDDER_USER = {
  userId: '7',
  email: 'bidder@example.com',
  username: 'bidder_one',
  userRole: 'BIDDER',
  accountStatus: 'ACTIVE',
};

function renderRegister(fetchMock) {
  vi.stubGlobal('fetch', fetchMock);
  return render(
    <MemoryRouter>
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function fillCommon(password = 'Strong Unique Passphrase 2026!') {
  fireEvent.change(screen.getByLabelText(/email/i), {
    target: { value: 'bidder@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/username/i), {
    target: { value: 'bidder_one' },
  });
  // Anchored: the Show/Hide password toggle carries an aria-label that also
  // contains "password", so the field query must match the label exactly.
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: password },
  });
}

describe('registration payload builders (backend contract)', () => {
  it('builds the exact INDIVIDUAL payload and never trims the password', () => {
    const payload = buildRegistrationPayload({
      bidderType: 'INDIVIDUAL',
      email: '  Bidder@Example.com ',
      username: '  bidder_one ',
      password: '  Strong Unique Passphrase 2026!  ',
      fname: ' Ahmed ',
      minit: ' ',
      lname: ' Hassan ',
      nationalId: ' 28501011234567 ',
    });

    expect(payload).toEqual({
      email: 'Bidder@Example.com',
      username: 'bidder_one',
      password: '  Strong Unique Passphrase 2026!  ',
      bidderType: 'INDIVIDUAL',
      fname: 'Ahmed',
      minit: null,
      lname: 'Hassan',
      nationalId: '28501011234567',
    });
  });

  it('builds the exact DEALER payload with backend field names', () => {
    const payload = buildRegistrationPayload({
      bidderType: 'DEALER',
      email: 'dealer@example.com',
      username: 'dealer_account',
      password: 'Strong Unique Passphrase 2026!',
      companyName: 'Example Trading Company',
      commercialRegisterNo: '123456',
      taxRegisterNo: '987654',
      taxCardExpiryDate: futureDateOnly(400),
    });

    expect(payload).toEqual({
      email: 'dealer@example.com',
      username: 'dealer_account',
      password: 'Strong Unique Passphrase 2026!',
      bidderType: 'DEALER',
      companyName: 'Example Trading Company',
      commercialRegisterNo: '123456',
      taxRegisterNo: '987654',
      taxCardExpiryDate: futureDateOnly(400),
    });
  });

  it('rejects a national ID that is not exactly 14 digits (any first digit allowed)', () => {
    const base = {
      bidderType: 'INDIVIDUAL',
      email: 'a@example.com',
      username: 'bidder_one',
      password: 'Strong Unique Passphrase 2026!',
      fname: 'Ahmed',
      lname: 'Hassan',
    };
    expect(validateRegistration({ ...base, nationalId: '123' }).nationalId).toMatch(/14 digits/);
    // First digit is not restricted to 2/3 by the backend schema.
    expect(validateRegistration({ ...base, nationalId: '98501011234567' }).nationalId).toBeUndefined();
  });

  it('requires a valid future dealer tax card expiry date', () => {
    const base = {
      bidderType: 'DEALER',
      email: 'd@example.com',
      username: 'dealer_one',
      password: 'Strong Unique Passphrase 2026!',
      companyName: 'Example',
      commercialRegisterNo: '1',
      taxRegisterNo: '2',
    };
    expect(validateRegistration({ ...base, taxCardExpiryDate: '2000-01-01' }).taxCardExpiryDate).toMatch(/future/);
    expect(validateRegistration({ ...base, taxCardExpiryDate: '2999-12-31' }).taxCardExpiryDate).toBeUndefined();
  });
});

describe('RegisterPage UI', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => {
    setCsrfToken(null);
    vi.unstubAllGlobals();
  });

  it('has no native maxlength on National ID and sanitizes formatted paste input', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());
    const input = screen.getByLabelText(/national id/i);
    expect(input.hasAttribute('maxlength')).toBe(false);
    fireEvent.change(input, { target: { value: '2850-1011-2345-67' } });
    await waitFor(() => expect(input.value).toBe('28501011234567'));
  });

  it('tolerates null validation detail entries from the backend', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') {
        return jsonResponse(400, {
          error: 'Validation failed',
          details: [null, 42, { path: ['email'], message: 'Email is invalid.' }],
        });
      }
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());
    fireEvent.click(screen.getByText('Dealer / Company'));
    fillCommon();
    fireEvent.change(screen.getByLabelText(/company name/i), { target: { value: 'Example Co' } });
    fireEvent.change(screen.getByLabelText(/commercial register/i), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText(/tax register/i), { target: { value: '456' } });
    fireEvent.change(screen.getByLabelText(/tax card expiry/i), { target: { value: futureDateOnly(400) } });
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));
    expect(
      await screen.findByText('Email is invalid.', {
        selector: '#register-email-error',
      }),
    ).toBeTruthy();
  });

  it('does not offer public ADMIN or SELLER registration', async () => {
    renderRegister(vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })));
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());
    expect(screen.queryByRole('option', { name: /admin/i })).toBeNull();
    expect(screen.queryByRole('option', { name: /seller/i })).toBeNull();
    expect(screen.queryByLabelText(/role/i)).toBeNull();
  });

  it('switching to Dealer shows dealer fields and hides individual fields', async () => {
    renderRegister(vi.fn(async () => jsonResponse(401, { error: 'Authentication required' })));
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    expect(screen.getByLabelText(/national id/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Dealer / Company'));

    expect(screen.getByLabelText(/company name/i)).toBeTruthy();
    expect(screen.getByLabelText(/commercial register/i)).toBeTruthy();
    expect(screen.getByLabelText(/tax register/i)).toBeTruthy();
    expect(screen.getByLabelText(/tax card expiry/i)).toBeTruthy();
    expect(screen.queryByLabelText(/national id/i)).toBeNull();
  });

  it('submits the exact INDIVIDUAL payload', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') {
        return jsonResponse(201, { user: BIDDER_USER, csrfToken: 'csrf-reg' });
      }
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillCommon();
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: 'Ahmed' } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: 'Hassan' } });
    fireEvent.change(screen.getByLabelText(/national id/i), {
      target: { value: '28501011234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/register')).toBe(true),
    );
    const call = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/register');
    expect(call[1].method).toBe('POST');
    expect(call[1].credentials).toBe('include');
    expect(JSON.parse(call[1].body)).toEqual({
      email: 'bidder@example.com',
      username: 'bidder_one',
      password: 'Strong Unique Passphrase 2026!',
      bidderType: 'INDIVIDUAL',
      fname: 'Ahmed',
      minit: null,
      lname: 'Hassan',
      nationalId: '28501011234567',
    });
  });

  it('submits the exact DEALER payload after switching types', async () => {
    const dealerUser = { ...BIDDER_USER, bidderType: 'DEALER' };
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') {
        return jsonResponse(201, { user: dealerUser, csrfToken: 'csrf-dealer' });
      }
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fireEvent.click(screen.getByText('Dealer / Company'));
    fillCommon();
    fireEvent.change(screen.getByLabelText(/company name/i), {
      target: { value: 'Example Trading Company' },
    });
    fireEvent.change(screen.getByLabelText(/commercial register/i), {
      target: { value: '123456' },
    });
    fireEvent.change(screen.getByLabelText(/tax register/i), { target: { value: '987654' } });
    fireEvent.change(screen.getByLabelText(/tax card expiry/i), {
      target: { value: futureDateOnly(400) },
    });
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/register')).toBe(true),
    );
    const call = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/register');
    expect(JSON.parse(call[1].body)).toEqual({
      email: 'bidder@example.com',
      username: 'bidder_one',
      password: 'Strong Unique Passphrase 2026!',
      bidderType: 'DEALER',
      companyName: 'Example Trading Company',
      commercialRegisterNo: '123456',
      taxRegisterNo: '987654',
      taxCardExpiryDate: futureDateOnly(400),
    });
  });

  it('shows backend validation errors and blocks invalid national IDs locally', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      return jsonResponse(400, { error: 'Validation failed' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillCommon('short');
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: 'Ahmed' } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: 'Hassan' } });
    fireEvent.change(screen.getByLabelText(/national id/i), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() => expect(screen.getByText(/14 digits/i)).toBeTruthy());
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/register')).toBe(false);
  });
});

// --- Redesigned split-screen register page ---

function notFoundFetch() {
  return vi.fn(async (url) => {
    if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
    return jsonResponse(404, { error: 'not found' });
  });
}

function validIndividualFetch() {
  return vi.fn(async (url) => {
    if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
    if (url === '/api/auth/register') {
      return jsonResponse(201, { user: BIDDER_USER, csrfToken: 'csrf-reg' });
    }
    return jsonResponse(404, { error: 'not found' });
  });
}

function fillIndividual() {
  fillCommon();
  fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: 'Ahmed' } });
  fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: 'Hassan' } });
  fireEvent.change(screen.getByLabelText(/national id/i), {
    target: { value: '28501011234567' },
  });
}

function LoginProbe() {
  const location = useLocation();
  return <div data-testid="login-probe">{location.state?.message ?? 'no message'}</div>;
}

function renderRegisterRoutes(fetchMock) {
  vi.stubGlobal('fetch', fetchMock);
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <AuthProvider>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/bidder" element={<div>bidder home</div>} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('RegisterPage layout (Login design system)', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('renders the split-screen structure with one flag stripe and the register slip', async () => {
    renderRegister(notFoundFetch());
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    expect(document.querySelector('.login-page.login-page--register')).not.toBeNull();
    expect(document.querySelector('.login-page__brand')).not.toBeNull();
    expect(document.querySelector('.login-page__register-slip')).not.toBeNull();
    expect(document.querySelector('.login-page__form--register')).not.toBeNull();
    expect(document.querySelector('.login-page__form-wrap--register')).not.toBeNull();

    // The old centered card layout is gone.
    expect(document.querySelector('.auth-card')).toBeNull();

    // Brand panel: portal title, Arabic subtitle, single flag stripe.
    expect(screen.getByText(/Egyptian Government Asset Auction Portal/)).toBeTruthy();
    expect(document.querySelector('[lang="ar"]')).not.toBeNull();
    expect(document.querySelectorAll('.egypt-flag-stripe')).toHaveLength(1);

    // Auction register preview rows.
    expect(screen.getByText('Session')).toBeTruthy();
    expect(screen.getByText('Release pass')).toBeTruthy();
  });

  it('exposes valid tab ARIA with a single existing tabpanel', async () => {
    renderRegister(notFoundFetch());
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    const individual = screen.getByRole('tab', { name: 'Individual Bidder' });
    const dealer = screen.getByRole('tab', { name: 'Dealer / Company' });

    expect(individual.getAttribute('aria-selected')).toBe('true');
    expect(individual.getAttribute('tabindex')).toBe('0');
    expect(dealer.getAttribute('aria-selected')).toBe('false');
    expect(dealer.getAttribute('tabindex')).toBe('-1');

    // Both tabs reference a panel that exists in the DOM right now.
    expect(document.getElementById(individual.getAttribute('aria-controls'))).not.toBeNull();
    expect(document.getElementById(dealer.getAttribute('aria-controls'))).not.toBeNull();

    const panel = screen.getByRole('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(individual.id);
    expect(panel.hasAttribute('tabindex')).toBe(false);
    expect(panel.contains(screen.getByLabelText(/national id/i))).toBe(true);
  });

  it('supports Arrow, Home and End key navigation between the tabs', async () => {
    renderRegister(notFoundFetch());
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    const individual = screen.getByRole('tab', { name: 'Individual Bidder' });
    const dealer = screen.getByRole('tab', { name: 'Dealer / Company' });

    individual.focus();
    fireEvent.keyDown(individual, { key: 'ArrowRight' });
    expect(dealer.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(dealer);
    expect(screen.getByLabelText(/company name/i)).toBeTruthy();

    fireEvent.keyDown(dealer, { key: 'ArrowLeft' });
    expect(individual.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(individual);

    fireEvent.keyDown(individual, { key: 'End' });
    expect(dealer.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(dealer, { key: 'Home' });
    expect(individual.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(individual);
  });
});

describe('RegisterPage field behavior', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('sanitizes the national ID to digits only, capped at 14', async () => {
    renderRegister(notFoundFetch());
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    const input = screen.getByLabelText(/national id/i);
    fireEvent.change(input, { target: { value: '28a5-0101 12x34567' } });
    expect(input.value).toBe('28501011234567');

    fireEvent.change(input, { target: { value: '2850101123456789' } });
    expect(input.value).toBe('28501011234567');
  });

  it('toggles password visibility with an accessible pressed state', async () => {
    renderRegister(notFoundFetch());
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    const input = screen.getByLabelText(/^password$/i);
    const toggle = screen.getByRole('button', { name: 'Show password' });

    expect(input.type).toBe('password');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Hide password' })).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input.type).toBe('password');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('focuses the first invalid field after a failed submit', async () => {
    renderRegister(notFoundFetch());
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText(/^email$/i));
    });
    expect(screen.getByText('Please fix the highlighted fields.')).not.toBeNull();
    expect(screen.getByText('Email is required.')).not.toBeNull();
  });

  it('preserves email casing while typing and normalizes on blur and in the payload', async () => {
    const fetchMock = validIndividualFetch();
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillIndividual();
    const emailInput = screen.getByLabelText(/^email$/i);
    fireEvent.change(emailInput, { target: { value: ' Bidder@Example.COM ' } });
    // Mid-typing edits are preserved (the email input trims surrounding
    // whitespace itself) so the cursor does not jump.
    expect(emailInput.value).toBe('Bidder@Example.COM');
    fireEvent.change(emailInput, { target: { value: ' Bidder@Example.coM ' } });
    expect(emailInput.value).toBe('Bidder@Example.coM');

    fireEvent.blur(emailInput);
    expect(emailInput.value).toBe('bidder@example.com');

    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => c[0] === '/api/auth/register')).toBe(true),
    );
    const call = fetchMock.mock.calls.find((c) => c[0] === '/api/auth/register');
    expect(JSON.parse(call[1].body).email).toBe('bidder@example.com');
  });

  it('blocks duplicate submissions while a registration is in flight', async () => {
    let releaseRegister;
    const fetchMock = vi.fn((url) => {
      if (url === '/api/auth/me') return Promise.resolve(jsonResponse(401, { error: 'x' }));
      if (url === '/api/auth/register') {
        return new Promise((resolve) => {
          releaseRegister = () =>
            resolve(jsonResponse(201, { user: BIDDER_USER, csrfToken: 'csrf-reg' }));
        });
      }
      return Promise.resolve(jsonResponse(404, { error: 'not found' }));
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillIndividual();
    const submit = screen.getByRole('button', { name: /^register$/i });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(submit.disabled).toBe(true);
    expect(submit.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('form').getAttribute('aria-busy')).toBe('true');
    expect(
      fetchMock.mock.calls.filter((c) => c[0] === '/api/auth/register'),
    ).toHaveLength(1);

    releaseRegister();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^register$/i }).disabled).toBe(false),
    );
    expect(
      fetchMock.mock.calls.filter((c) => c[0] === '/api/auth/register'),
    ).toHaveLength(1);
  });
});

describe('RegisterPage server errors', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('maps server field errors to their inputs and shows unmapped messages in the banner', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') {
        return jsonResponse(400, {
          error: 'Validation failed',
          details: [
            { location: 'body', path: 'nationalId', message: 'National ID is already registered' },
            { location: 'body', path: 'fname', message: 'First name is reserved' },
            { location: 'body', path: 'internalRef', message: 'Reference check failed' },
          ],
        });
      }
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillIndividual();
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() =>
      expect(screen.getByText('National ID is already registered')).not.toBeNull(),
    );
    expect(screen.getByText('First name is reserved')).not.toBeNull();
    expect(screen.getByLabelText(/national id/i).getAttribute('aria-invalid')).toBe('true');

    // Focus moves to the first invalid field (first name precedes national ID).
    expect(document.activeElement).toBe(screen.getByLabelText(/first name/i));

    // Unmapped detail messages land in the role="alert" banner.
    expect(screen.getByRole('alert').textContent).toContain('Reference check failed');
  });

  it('shows the registration rate-limit message on 429', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') return jsonResponse(429, { error: 'Too many requests' });
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillIndividual();
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Too many registration attempts',
      ),
    );
  });

  it('shows the duplicate-details message on 409', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') {
        return jsonResponse(409, {
          error: 'Unable to complete registration with the provided details',
        });
      }
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegister(fetchMock);
    await waitFor(() => expect(screen.getByText('Individual Bidder')).toBeTruthy());

    fillIndividual();
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Unable to complete registration with the provided details',
      ),
    );
  });
});

describe('RegisterPage success flows', () => {
  beforeEach(() => setCsrfToken(null));
  afterEach(() => setCsrfToken(null));

  it('routes to the bidder home when registration establishes a session', async () => {
    renderRegisterRoutes(validIndividualFetch());

    fillIndividual();
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    expect(await screen.findByText('bidder home')).not.toBeNull();
  });

  it('falls back to the login confirmation when no session is returned', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/me') return jsonResponse(401, { error: 'x' });
      if (url === '/api/auth/register') {
        return jsonResponse(201, { csrfToken: 'csrf-only' });
      }
      return jsonResponse(404, { error: 'not found' });
    });
    renderRegisterRoutes(fetchMock);

    fillIndividual();
    fireEvent.click(screen.getByRole('button', { name: /^register$/i }));

    const probe = await screen.findByTestId('login-probe');
    expect(probe.textContent).toContain('Account created. Please log in.');
  });
});

describe('registration validation rules', () => {
  it('enforces the 12–128 password range without trimming whitespace', () => {
    const base = {
      bidderType: 'INDIVIDUAL',
      email: 'a@example.com',
      username: 'bidder_one',
      fname: 'Ahmed',
      lname: 'Hassan',
      nationalId: '28501011234567',
    };

    expect(validateRegistration({ ...base, password: 'a'.repeat(11) }).password).toMatch(/12–128/);
    expect(validateRegistration({ ...base, password: 'a'.repeat(12) }).password).toBeUndefined();
    expect(validateRegistration({ ...base, password: 'a'.repeat(128) }).password).toBeUndefined();
    expect(validateRegistration({ ...base, password: 'a'.repeat(129) }).password).toMatch(/12–128/);

    // 12 characters including surrounding spaces: valid only when untrimmed.
    expect(validateRegistration({ ...base, password: '  abcdefgh  ' }).password).toBeUndefined();
    expect(validateRegistration({ ...base, password: 'abcdefgh' }).password).toMatch(/12–128/);
  });

  it('rejects impossible or past tax card dates and accepts future ones', () => {
    const base = {
      bidderType: 'DEALER',
      email: 'd@example.com',
      username: 'dealer_one',
      password: 'Strong Unique Passphrase 2026!',
      companyName: 'Example Trading Company',
      commercialRegisterNo: '123456',
      taxRegisterNo: '987654',
    };

    expect(
      validateRegistration({ ...base, taxCardExpiryDate: '2027-02-30' }).taxCardExpiryDate,
    ).toMatch(/future/);
    expect(
      validateRegistration({ ...base, taxCardExpiryDate: 'not-a-date' }).taxCardExpiryDate,
    ).toMatch(/future/);
    expect(
      validateRegistration({ ...base, taxCardExpiryDate: futureDateOnly(400) }).taxCardExpiryDate,
    ).toBeUndefined();
  });

  it('requires a national ID of exactly 14 digits in the form', () => {
    const base = {
      bidderType: 'INDIVIDUAL',
      email: 'a@example.com',
      username: 'bidder_one',
      password: 'Strong Unique Passphrase 2026!',
      fname: 'Ahmed',
      lname: 'Hassan',
    };

    expect(validateRegistration({ ...base, nationalId: '2850101123456' }).nationalId).toMatch(
      /14 digits/,
    );
    expect(validateRegistration({ ...base, nationalId: '285010112345678' }).nationalId).toMatch(
      /14 digits/,
    );
    expect(
      validateRegistration({ ...base, nationalId: '28501011234567' }).nationalId,
    ).toBeUndefined();
  });
});
