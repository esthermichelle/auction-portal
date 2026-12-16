import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { AuthProvider } from '../context/AuthContext.jsx';
import { buildRegistrationPayload, RegisterPage, validateRegistration } from './RegisterPage.jsx';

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
  fireEvent.change(screen.getByLabelText(/password/i), {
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
      taxCardExpiryDate: '2027-12-31',
    });

    expect(payload).toEqual({
      email: 'dealer@example.com',
      username: 'dealer_account',
      password: 'Strong Unique Passphrase 2026!',
      bidderType: 'DEALER',
      companyName: 'Example Trading Company',
      commercialRegisterNo: '123456',
      taxRegisterNo: '987654',
      taxCardExpiryDate: '2027-12-31',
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
  afterEach(() => setCsrfToken(null));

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
      target: { value: '2027-12-31' },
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
      taxCardExpiryDate: '2027-12-31',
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
