import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BidderDashboardPage } from './BidderDashboardPage.jsx';
import { AuthContext } from '../context/AuthContext.jsx';

const user = {
  userId: '1',
  email: 'bidder@example.com',
  username: 'bidder_one',
  userRole: 'BIDDER',
  accountStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  bidderType: 'INDIVIDUAL',
};

function renderDashboard() {
  return render(
    <AuthContext.Provider
      value={{
        user,
        isLoading: false,
        isAuthenticated: true,
        isDefaulted: false,
        isDealerTaxExpired: false,
        sessionError: '',
        login: vi.fn(),
        register: vi.fn(),
        logout: vi.fn(),
        refreshSession: vi.fn(),
      }}
    >
      <BidderDashboardPage />
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  vi.stubEnv('VITE_BIDDER_MOCK', 'true');
});

describe('BidderDashboardPage', () => {
  it('renders the dashboard hero, eligibility checks and the session list', async () => {
    renderDashboard();

    expect(screen.getByText('Bidder Dashboard')).toBeTruthy();
    expect(screen.getByText('Eligibility checks')).toBeTruthy();
    expect(
      screen.getByText(/Identity verification approved\./),
    ).toBeTruthy();
    expect(
      await screen.findByText(
        'Ministry of Finance — Surplus Government Fleet Vehicles',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Alexandria & Port Said Customs — Commercial Machinery Lots'),
    ).toBeTruthy();
  });

  it('searches sessions by title', async () => {
    renderDashboard();

    const searchInput = screen.getByLabelText(/search sessions/i);
    fireEvent.change(searchInput, { target: { value: 'Customs' } });

    await waitFor(() => {
      expect(
        screen.queryByText('Ministry of Finance — Surplus Government Fleet Vehicles'),
      ).toBeNull();
    });
    expect(
      await screen.findByText(
        'Alexandria & Port Said Customs — Commercial Machinery Lots',
      ),
    ).toBeTruthy();
  });

  it('filters sessions by status', async () => {
    renderDashboard();

    const statusSelect = screen.getByLabelText(/filter sessions by status/i);
    fireEvent.change(statusSelect, { target: { value: 'OPEN' } });

    await waitFor(() => {
      expect(
        screen.queryByText('New Administrative Capital — Surplus Office & IT Assets'),
      ).toBeNull();
    });
    expect(
      await screen.findByText(
        'Ministry of Finance — Surplus Government Fleet Vehicles',
      ),
    ).toBeTruthy();
  });

  it('opens the registration dialog, shows eligibility and deposit, and confirms registration', async () => {
    renderDashboard();

    const registerButtons = await screen.findAllByText('Register for this session');
    fireEvent.click(registerButtons[0]);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Register for session')).toBeTruthy();
    expect(within(dialog).getByText('Required refundable deposit')).toBeTruthy();
    expect(
      within(dialog).getByText(/Session is OPEN for registration/),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByText('Confirm Registration'));

    await waitFor(() => {
      expect(screen.queryByText('Register for session')).toBeNull();
    });
    // Switch to the deposits tab to confirm the new HELD deposit exists.
    fireEvent.click(screen.getByRole('tab', { name: 'Deposits' }));
    expect(await screen.findByText('DEP-REF-1005')).toBeTruthy();
  });

  it('opens the bid dialog and rejects a bid below the minimum', async () => {
    renderDashboard();

    const placeBidButtons = await screen.findAllByText('Place bid');
    fireEvent.click(placeBidButtons[0]);

    expect(await screen.findByText('Place bid', { selector: 'h2' })).toBeTruthy();
    expect(screen.getByText('Minimum valid next bid')).toBeTruthy();

    const amountInput = screen.getByLabelText(/bid amount/i);
    fireEvent.change(amountInput, { target: { value: '100' } });
    fireEvent.click(screen.getByText('Submit bid'));

    expect(
      await screen.findByText(/Bid amount must be at least/),
    ).toBeTruthy();
  });

  it('shows wins with approval status and allows payment for an approved win', async () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('tab', { name: 'My Wins & Payments' }));

    expect(
      await screen.findByText('2020 Mitsubishi L200 Double Cab 4x4 Pickup'),
    ).toBeTruthy();
    expect(screen.getByText('PENDING_APPROVAL')).toBeTruthy();

    fireEvent.click(screen.getByText('Pay Now'));

    expect(await screen.findByText('Pay for win')).toBeTruthy();
    expect(screen.getByText('Balance due')).toBeTruthy();
  });

  it('shows release passes with a demo watermark in mock mode', async () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('tab', { name: 'Release Passes' }));

    expect(await screen.findByText('DEMO-PASS-0001')).toBeTruthy();
    expect(screen.getAllByText('DEMO').length).toBeGreaterThan(0);
    const printButtons = await screen.findAllByText('Print');
    expect(printButtons.length).toBeGreaterThan(0);
  });

  it('shows deposit summaries and the deposit status table', async () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('tab', { name: 'Deposits' }));

    expect(await screen.findByText('Held deposits')).toBeTruthy();
    expect(screen.getByText('DEP-REF-1001')).toBeTruthy();
  });
});
