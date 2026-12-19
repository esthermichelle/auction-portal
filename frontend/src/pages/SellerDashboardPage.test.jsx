import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SellerDashboardPage } from './SellerDashboardPage.jsx';
import { resetSellerMock } from '../api/sellerMock.js';
import { ReleasePassModal } from '../components/seller/ReleasePassModal.jsx';
import { WinnerDecisionModal } from '../components/seller/WinnerDecisionModal.jsx';

const api = vi.hoisted(() => ({
  resetSellerMock: vi.fn(),
  fetchSellerLots: vi.fn(),
  fetchManagedSessions: vi.fn(),
  fetchListingReleasePass: vi.fn(),
  loadListingReleasePass: vi.fn(),
  fetchStorageSites: vi.fn(),
  issueListingReleasePass: vi.fn(),
  approveListingWinner: vi.fn(),
  rejectListingWinner: vi.fn(),
  deleteSellerItem: vi.fn(),
  createSellerSession: vi.fn(),
  isLotCompatibleWithSession: (lotType, sessionType) => sessionType === 'SINGLE_VEHICLES'
    ? lotType === 'SINGLE'
    : sessionType === 'BULK_AND_SCRAP' && ['BULK', 'SCRAP'].includes(lotType),
  validateSessionForm: () => ({}),
  validateListingPricing: () => ({}),
  toDatetimeLocalValue: (value) => value || '',
  fromDatetimeLocalValue: (value) => value || null,
  formatDateTime: () => 'Today',
  isSellerMockMode: vi.fn(() => false),
  SELLER_DEMO_MODE_BANNER: 'Demo mode',
}));
vi.mock('../api/seller.js', () => api);

beforeEach(() => {
  resetSellerMock();
  api.resetSellerMock();
  api.fetchSellerLots.mockResolvedValue([]);
  api.fetchManagedSessions.mockResolvedValue([]);
  api.fetchListingReleasePass.mockResolvedValue(null);
  api.loadListingReleasePass.mockResolvedValue({ status: 'missing' });
  api.fetchStorageSites.mockResolvedValue([]);
  api.issueListingReleasePass.mockResolvedValue({});
  api.approveListingWinner.mockResolvedValue({});
  api.rejectListingWinner.mockResolvedValue({});
  api.deleteSellerItem.mockResolvedValue(undefined);
  api.createSellerSession.mockResolvedValue({ sessionId: 'NEW', sessionType: 'SINGLE_VEHICLES' });
});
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
    api.loadListingReleasePass.mockImplementation(async (id) => id === 'paid-issued'
      ? { status: 'loaded', pass: { releasePassCode: 'RP-123' } }
      : { status: 'missing' });
    render(<SellerDashboardPage />);
    await waitFor(() => expect(screen.getByText('1', { selector: 'strong' })).toBeTruthy());
    expect(api.loadListingReleasePass).toHaveBeenCalledTimes(2);
  });

  it('shows a partial release-pass lookup error once and keeps successful passes visible', async () => {
    api.fetchManagedSessions.mockResolvedValue([{
      sessionId: 'S-1', sessionStatus: 'CLOSED', listings: [
        { listingId: 'issued', lotId: '1', lotType: 'SINGLE', listingStatus: 'PAID', winningPrice: 100, winnerBidderId: 'B-1' },
        { listingId: 'failed', lotId: '2', lotType: 'SINGLE', listingStatus: 'PAID', winningPrice: 200, winnerBidderId: 'B-2' },
      ],
    }]);
    api.loadListingReleasePass.mockImplementation(async (id) => id === 'failed'
      ? { status: 'error', message: 'lookup failed' }
      : { status: 'loaded', pass: { releasePassCode: 'RP-SUCCESS', issueDate: '2026-01-01T10:00:00Z' } });
    render(<SellerDashboardPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Release Passes' }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    expect(screen.getByRole('alert').textContent).toContain('lookup failed');
    expect(await screen.findByText('RP-SUCCESS')).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('shows a returned draft reason in Seller Sessions', async () => {
    api.fetchManagedSessions.mockResolvedValue([{
      sessionId: 'S-RETURNED',
      sessionStatus: 'DRAFT',
      sessionType: 'SINGLE_VEHICLES',
      returnReason: 'Correct the listing schedule before resubmitting.',
      listings: [],
    }]);
    render(<SellerDashboardPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Auction Sessions' }));
    expect(await screen.findByText(/Returned for changes:/)).toBeTruthy();
    expect(screen.getByText('Correct the listing schedule before resubmitting.')).toBeTruthy();
  });

  it('counts only confirmed missing passes and offers Retry without issuing on lookup errors', async () => {
    api.fetchManagedSessions.mockResolvedValue([{
      sessionId: 'S-PAID',
      sessionStatus: 'CLOSED',
      listings: [
        { listingId: 'missing', listingStatus: 'PAID', lotId: '1', winningPrice: 100 },
        { listingId: 'error', listingStatus: 'PAID', lotId: '2', winningPrice: 200 },
      ],
    }]);
    api.loadListingReleasePass.mockImplementation(async (listingId) => listingId === 'error'
      ? { status: 'error', message: 'Release pass service unavailable.' }
      : { status: 'missing' });
    render(<SellerDashboardPage />);
    await waitFor(() => expect(screen.getByText('Paid Awaiting Release Pass').parentElement.querySelector('strong').textContent).toBe('1'));
    fireEvent.click(await screen.findByRole('tab', { name: 'Release Passes' }));
    expect(await screen.findByText(/Could not verify release pass status for listing #error/)).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Issue Release Pass' })).toHaveLength(1);

    api.loadListingReleasePass.mockImplementation(async () => ({ status: 'loaded', pass: { releasePassCode: 'RP-READY' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect((await screen.findAllByText('RP-READY')).length).toBeGreaterThan(0);
  });

  it('preloads storage sites when the lots tab mounts', async () => {
    render(<SellerDashboardPage />);
    await waitFor(() => expect(api.fetchStorageSites).toHaveBeenCalledTimes(1));
  });

  it('blocks an incompatible newly created session before attaching the lot', async () => {
    api.fetchSellerLots.mockResolvedValue([{
      lotId: 'SCRAP-LOT',
      lotType: 'SCRAP',
      lotStatus: 'AVAILABLE',
      items: [{ itemId: 'ITEM-1', description: 'Scrap material' }],
    }]);
    api.createSellerSession.mockResolvedValue({ sessionId: 'NEW', sessionType: 'SINGLE_VEHICLES', listings: [] });
    render(<SellerDashboardPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Assign / Re-list to Session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create new draft session' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Starts'), { target: { value: '2099-01-01T10:00' } });
    fireEvent.change(within(dialog).getByLabelText('Ends'), { target: { value: '2099-01-01T11:00' } });
    fireEvent.change(within(dialog).getByLabelText('Deposit amount'), { target: { value: '100' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create session' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not compatible.*not attached/i);
    expect(screen.queryByRole('button', { name: 'Set pricing and assign' })).toBeNull();
  });

  it('locks Release Pass dismissal while busy and clears stale errors for another listing', async () => {
    const onClose = vi.fn();
    api.issueListingReleasePass.mockRejectedValueOnce(new Error('Issue failed for first listing.'));
    const view = render(<ReleasePassModal open listing={{ listingId: '1', lotId: '11' }} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Issue pass' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Issue failed for first listing.');
    view.rerender(<ReleasePassModal open={false} listing={{ listingId: '1', lotId: '11' }} onClose={onClose} />);
    view.rerender(<ReleasePassModal open listing={{ listingId: '2', lotId: '22' }} onClose={onClose} />);
    expect(screen.queryByRole('alert')).toBeNull();

    let resolveIssue;
    api.issueListingReleasePass.mockReturnValueOnce(new Promise((resolve) => { resolveIssue = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Issue pass' }));
    expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    resolveIssue({});
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('locks winner decision dismissal while busy and clears the previous listing error', async () => {
    const onClose = vi.fn();
    api.approveListingWinner.mockRejectedValueOnce(new Error('Could not approve first listing.'));
    const view = render(<WinnerDecisionModal open listing={{ listingId: '1', lotId: '11' }} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve winner' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not approve first listing.');
    view.rerender(<WinnerDecisionModal open={false} listing={{ listingId: '1', lotId: '11' }} onClose={onClose} />);
    view.rerender(<WinnerDecisionModal open listing={{ listingId: '2', lotId: '22' }} onClose={onClose} />);
    expect(screen.queryByRole('alert')).toBeNull();

    let resolveApproval;
    api.approveListingWinner.mockReturnValueOnce(new Promise((resolve) => { resolveApproval = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve winner' }));
    expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    resolveApproval({});
    await waitFor(() => expect(onClose).toHaveBeenCalled());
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
