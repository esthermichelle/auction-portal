import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SellerDashboardPage } from './SellerDashboardPage.jsx';
import { resetSellerMock } from '../api/sellerMock.js';

const api = vi.hoisted(() => ({ resetSellerMock: vi.fn(), fetchSellerLots: vi.fn(), fetchManagedSessions: vi.fn(), fetchListingReleasePass: vi.fn(), toDatetimeLocalValue: (value) => value || '', fromDatetimeLocalValue: (value) => value || null, isSellerMockMode: vi.fn(() => false), SELLER_DEMO_MODE_BANNER: 'Demo mode' }));
vi.mock('../api/seller.js', () => api);

beforeEach(() => { resetSellerMock(); api.resetSellerMock(); api.fetchSellerLots.mockResolvedValue([]); api.fetchManagedSessions.mockResolvedValue([]); api.fetchListingReleasePass.mockResolvedValue(null); });
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('SellerDashboardPage', () => {
  it('loads records, presents the overview, and supports keyboard tab navigation', async () => {
    render(<SellerDashboardPage />);
    await waitFor(() => expect(api.fetchSellerLots).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: 'Seller Dashboard' })).toBeTruthy();
    const tab = screen.getByRole('tab', { name: 'Lots & Inventory' });
    tab.focus(); fireEvent.keyDown(tab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Auction Sessions' }).getAttribute('aria-selected')).toBe('true');
  });

  it('shows the persistent demo banner when mock mode is active', async () => {
    api.isSellerMockMode.mockReturnValue(true);
    render(<SellerDashboardPage />);
    expect(await screen.findByText('Demo mode')).toBeTruthy();
  });

  it('does not render a nested main landmark', async () => {
    render(<SellerDashboardPage />);
    await waitFor(() => expect(api.fetchManagedSessions).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('main')).toBeNull();
  });

  it('counts only paid listings without an issued release pass', async () => {
    api.fetchManagedSessions.mockResolvedValue([{
      sessionId: 'S-1', sessionStatus: 'CLOSED', sessionType: 'SINGLE_VEHICLES', listings: [
        { listingId: 'paid-pending', listingStatus: 'PAID', lotId: '1' },
        { listingId: 'paid-issued', listingStatus: 'PAID', lotId: '2' },
        { listingId: 'not-paid', listingStatus: 'PENDING_APPROVAL', lotId: '3' },
      ],
    }]);
    api.fetchListingReleasePass.mockImplementation(async (id) => id === 'paid-issued' ? { releasePassCode: 'RP-123' } : null);
    render(<SellerDashboardPage />);
    await waitFor(() => expect(screen.getByText('1', { selector: 'strong' })).toBeTruthy());
    expect(api.fetchListingReleasePass).toHaveBeenCalledTimes(2);
  });

  it('keeps the overview loaded and does not refetch sessions for search input', async () => {
    render(<SellerDashboardPage />);
    await waitFor(() => expect(api.fetchManagedSessions).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('Search lots and sessions'), { target: { value: 'toyota' } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(api.fetchManagedSessions).toHaveBeenCalledTimes(1);
    expect(api.fetchSellerLots).toHaveBeenCalledTimes(1);
  });
});
