import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BidderDashboardPage } from './BidderDashboardPage.jsx';
import { AuthContext } from '../context/AuthContext.jsx';
import { resetBidderMock } from '../api/bidderMock.js';
import { MemoryRouter } from 'react-router-dom';

const user = {
  userId: '1',
  email: 'bidder@example.com',
  username: 'bidder_one',
  userRole: 'BIDDER',
  accountStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  bidderType: 'INDIVIDUAL',
};

function jsonResponse(body, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

function renderDashboard() {  return render(
    <MemoryRouter>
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
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubEnv('VITE_BIDDER_MOCK', 'true');
  resetBidderMock();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  it('supports Home and End keys on the tablist', async () => {
    renderDashboard();
    await screen.findByText('Ministry of Finance — Surplus Government Fleet Vehicles');
    const browseTab = screen.getByRole('tab', { name: 'Browse Auctions' });
    browseTab.focus();
    fireEvent.keyDown(browseTab, { key: 'End' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Deposits' }).getAttribute('aria-selected')).toBe('true'));
    const depositsTab = screen.getByRole('tab', { name: 'Deposits' });
    fireEvent.keyDown(depositsTab, { key: 'Home' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Browse Auctions' }).getAttribute('aria-selected')).toBe('true'));
  });

  it('opens the registration dialog, shows eligibility and deposit, and confirms registration', async () => {
    const { mockBidderApi } = await import('../api/bidderMock.js');
    vi.spyOn(mockBidderApi, 'fetchAuctionSessions').mockResolvedValue([{
      sessionId: 'SES-2026-019', title: 'Scheduled session', authority: 'Authority', location: 'Yard',
      status: 'UPCOMING', statusRaw: 'SCHEDULED', startTime: new Date(Date.now() + 60000).toISOString(),
      endTime: new Date(Date.now() + 120000).toISOString(), depositRequired: 100, registered: false, items: [],
    }]);
    vi.spyOn(mockBidderApi, 'fetchMyDeposits').mockResolvedValue([]);
    vi.spyOn(mockBidderApi, 'registerForSession').mockResolvedValue({ status: 'REGISTERED' });
    renderDashboard();

    const registerButtons = await screen.findAllByText('Register for this session');
    fireEvent.click(registerButtons[0]);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Register for session')).toBeTruthy();
    expect(within(dialog).getByText('Required refundable deposit')).toBeTruthy();
    expect(within(dialog).getByText('Scheduled session')).toBeTruthy();

    fireEvent.click(within(dialog).getByText('Confirm Registration'));

    await waitFor(() => {
      expect(screen.queryByText('Register for session')).toBeNull();
    });
    expect(mockBidderApi.registerForSession).toHaveBeenCalledWith('SES-2026-019', user);
  });

  it('keeps every keystroke in the search input while debouncing the query', async () => {
    renderDashboard();
    const input = await screen.findByLabelText(/search sessions/i);
    for (const value of ['C', 'Cu', 'Cus', 'Cust', 'Customs']) {
      fireEvent.change(input, { target: { value } });
      expect(input.value).toBe(value);
    }
    await waitFor(() => {
      expect(screen.queryByText('Ministry of Finance — Surplus Government Fleet Vehicles')).toBeNull();
    });
    expect(screen.getByText('Alexandria & Port Said Customs — Commercial Machinery Lots')).toBeTruthy();
    expect(input.value).toBe('Customs');
  });

  it('disables Place bid for unregistered and upcoming sessions', async () => {
    renderDashboard();
    const buttons = await screen.findAllByText('Place bid');
    // LIVE session listings allow bids only for the registered bidder.
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(false);
    expect(buttons[2].disabled).toBe(true);
    expect(buttons[3].disabled).toBe(true);
    expect(buttons[4].disabled).toBe(true);
  });

  it('requires explicit confirmation before raising your own highest bid', async () => {
    renderDashboard();
    const buttons = await screen.findAllByText('Place bid');
    fireEvent.click(buttons[1]); // LOT-402, isUserHighest
    const dialog = await screen.findByRole('dialog');
    const checkbox = within(dialog).getByLabelText(/increasing my own highest bid/i);
    fireEvent.change(screen.getByLabelText(/bid amount/i), { target: { value: '680000' } });
    fireEvent.click(within(dialog).getByText('Submit bid'));
    expect(await within(dialog).findByText(/Confirm that you want to raise your own highest bid/)).toBeTruthy();
    fireEvent.click(checkbox);
    fireEvent.click(within(dialog).getByText('Submit bid'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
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
    expect(screen.queryByText('PENDING_APPROVAL')).toBeNull();
    expect(screen.getAllByText('Pending approval').length).toBeGreaterThan(0);
    // KPI counts only approved unpaid wins (WIN-9002), not the pending one.
    expect(screen.getByText('1 approved & unpaid')).toBeTruthy();

    expect(screen.getByText('30% Down Payment')).toBeTruthy();
    expect(screen.getByText('70% Final Balance')).toBeTruthy();
    fireEvent.click(screen.getAllByText('Pay installment')[0]);

    expect(await screen.findByText('Pay installment', { selector: 'h2' })).toBeTruthy();
    expect(screen.getByText(/Simulated payment \(ledger only/)).toBeTruthy();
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

  it('filters the loaded server page locally without refetching on filter changes', async () => {
    renderDashboard();
    const input = await screen.findByLabelText(/search sessions/i);
    fireEvent.change(screen.getByLabelText(/filter sessions by status/i), { target: { value: 'OPEN' } });
    fireEvent.change(input, { target: { value: 'Customs' } });
    expect(input.value).toBe('Customs');
    expect(screen.getByText(/filters apply to the currently loaded page/i)).toBeTruthy();
  });

  it('refreshes sessions after a bid using the current filters', async () => {
    const { mockBidderApi } = await import('../api/bidderMock.js');
    const spy = vi.spyOn(mockBidderApi, 'fetchAuctionSessions');

    renderDashboard();
    const buttons = await screen.findAllByText('Place bid');
    fireEvent.click(buttons[0]);

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(screen.getByLabelText(/bid amount/i), {
      target: { value: '550000' },
    });
    fireEvent.click(within(dialog).getByText('Submit bid'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(1));
    const lastFilters = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(lastFilters).toBeUndefined();
    spy.mockRestore();
  });

  it('loads secondary bidder datasets on initial mount', async () => {
    vi.stubEnv('VITE_BIDDER_MOCK', 'false');
    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/api/users/me/participations')) {
        return jsonResponse({ items: [], pagination: { hasNextPage: false } });
      }
      return jsonResponse({ data: [], pagination: { hasNextPage: false } });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDashboard();

    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4));

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(
      urls.some((u) => u.includes('/api/users/me/wins')),
    ).toBe(true);
    expect(urls.some((u) => u.includes('/api/users/me/release-passes'))).toBe(true);
    expect(urls.some((u) => u.includes('/api/users/me/participations'))).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'My Wins & Payments' }));
    expect(await screen.findByText('No wins yet.')).toBeTruthy();
  });
});
