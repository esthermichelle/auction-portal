import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SellerDashboardPage } from './SellerDashboardPage.jsx';
import { resetSellerMock } from '../api/sellerMock.js';

const api = vi.hoisted(() => ({ resetSellerMock: vi.fn(), fetchSellerLots: vi.fn(), fetchManagedSessions: vi.fn(), isSellerMockMode: vi.fn(() => false), SELLER_DEMO_MODE_BANNER: 'Demo mode' }));
vi.mock('../api/seller.js', () => api);

beforeEach(() => { resetSellerMock(); api.resetSellerMock(); api.fetchSellerLots.mockResolvedValue([]); api.fetchManagedSessions.mockResolvedValue([]); });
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
});
