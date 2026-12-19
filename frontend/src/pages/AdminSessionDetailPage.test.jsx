import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminSessionDetailPage } from './AdminSessionDetailPage.jsx';

const pollingSpy = vi.fn();

vi.mock('../hooks/usePolling.js', () => ({
  usePolling: (...args) => pollingSpy(...args),
}));

vi.mock('../api/auctions.js', () => ({
  fetchListingBidHistory: vi.fn(),
  shouldPollPublicListing: (session, listing) => session?.sessionStatus === 'LIVE' && listing?.listingStatus === 'LIVE',
}));

vi.mock('../api/adminSessions.js', () => ({
  approveAdminSession: vi.fn(),
  cancelAdminSession: vi.fn(),
  extendAdminSession: vi.fn(),
  fetchAdminListingReleasePass: vi.fn(),
  fetchAdminManagedSessionById: vi.fn(),
  fetchAdminPaymentReceipt: vi.fn(),
  fetchAdminSessionParticipations: vi.fn(),
  getAdminSessionControlState: (session) => {
    const status = session?.sessionStatus ?? session?.status;
    const passed = Date.parse(session?.endTime ?? '') <= Date.now();
    return {
      canApprove: status === 'PENDING_APPROVAL',
      canReturn: status === 'PENDING_APPROVAL',
      canMonitor: ['SCHEDULED', 'LIVE', 'SUSPENDED'].includes(status),
      canSuspend: status === 'LIVE',
      canResume: status === 'SUSPENDED',
      resumeRequiresNewEndTime: status === 'SUSPENDED' && passed,
      canExtend: ['LIVE', 'SUSPENDED'].includes(status),
      canCancel: ['SCHEDULED', 'LIVE', 'SUSPENDED'].includes(status),
    };
  },
  joinSessionMonitor: vi.fn(),
  leaveSessionMonitor: vi.fn(),
  refundSessionDeposit: vi.fn(),
  resumeAdminSession: vi.fn(),
  returnAdminSession: vi.fn(),
  suspendAdminSession: vi.fn(),
  verifyAdminReleasePassCode: vi.fn(),
  validateExtendEndTime: (next, current) => {
    const nextTime = Date.parse(next);
    if (!Number.isFinite(nextTime)) return 'Enter a valid new end date and time.';
    if (nextTime <= Date.now()) return 'New end time must be in the future.';
    if (nextTime <= Date.parse(current)) return 'New end time must be later than the current end time.';
    return '';
  },
}));

import {
  approveAdminSession,
  cancelAdminSession,
  extendAdminSession,
  fetchAdminListingReleasePass,
  fetchAdminManagedSessionById,
  fetchAdminPaymentReceipt,
  fetchAdminSessionParticipations,
  joinSessionMonitor,
  leaveSessionMonitor,
  refundSessionDeposit,
  resumeAdminSession,
  returnAdminSession,
  suspendAdminSession,
  verifyAdminReleasePassCode,
} from '../api/adminSessions.js';
import { fetchListingBidHistory } from '../api/auctions.js';

const futureEnd = '2099-01-02T12:00:00.000Z';
const session = (status, endTime = futureEnd, listings = []) => ({
  sessionId: '7',
  sessionStatus: status,
  status,
  startTime: '2099-01-02T10:00:00.000Z',
  endTime,
  depositAmount: '100.00',
  sessionType: 'SINGLE_VEHICLES',
  listings,
});
const listing = (status = 'LIVE') => ({
  listingId: '22',
  lotId: '32',
  listingStatus: status,
  startingPrice: '1000.00',
});
const pagination = { page: 1, limit: 20, totalItems: 21, totalPages: 2, hasNextPage: true, hasPrevPage: false };
const participantRows = [
  { bidderId: '1', bidderUsername: 'bidder1', refundStatus: 'HELD', payment: null },
  { bidderId: '2', bidderUsername: 'bidder2', refundStatus: 'ELIGIBLE', payment: { paymentId: '91', paymentStatus: 'REFUNDED', amount: '100', transactionReference: 'SIM-91' } },
  { bidderId: '3', bidderUsername: 'bidder3', refundStatus: 'REFUNDED', payment: { paymentId: '92', amount: '100' } },
];

beforeEach(() => {
  vi.clearAllMocks();
  pollingSpy.mockClear();
  fetchAdminManagedSessionById.mockResolvedValue(session('LIVE', futureEnd, [listing()]));
  fetchAdminSessionParticipations.mockResolvedValue({ data: participantRows, pagination });
  fetchListingBidHistory.mockResolvedValue({
    data: [{ bidId: 'b1', bidderId: 'private-bidder-id', username: 'private-user-name', bidAmount: '1200', createdAt: futureEnd, rank: 1 }],
    summary: { highestBidAmount: '1200', minimumNextBid: '1250', bidCount: 1 },
    pagination,
  });
  approveAdminSession.mockResolvedValue({});
  returnAdminSession.mockResolvedValue({});
  joinSessionMonitor.mockResolvedValue({});
  leaveSessionMonitor.mockResolvedValue(undefined);
  suspendAdminSession.mockResolvedValue({});
  resumeAdminSession.mockResolvedValue({});
  extendAdminSession.mockResolvedValue({});
  cancelAdminSession.mockResolvedValue({});
  fetchAdminListingReleasePass.mockResolvedValue({ code: 'PASS-22', status: 'ISSUED' });
  verifyAdminReleasePassCode.mockResolvedValue({ code: 'PASS-22', status: 'VALID', sessionId: 7, listingId: 22 });
  fetchAdminPaymentReceipt.mockResolvedValue({ paymentId: '91', paymentType: 'DEPOSIT', paymentStatus: 'REFUNDED', amount: '100', transactionReference: 'SIM-91' });
  refundSessionDeposit.mockResolvedValue({});
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/sessions/7']}>
      <Routes>
        <Route path="/admin/sessions/:sessionId" element={<AdminSessionDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AdminSessionDetailPage', () => {
  it('loads the embedded session and gates pending approval actions', async () => {
    fetchAdminManagedSessionById.mockResolvedValue(session('PENDING_APPROVAL'));
    renderPage();
    expect(await screen.findByText('PENDING_APPROVAL')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Return to Draft' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Suspend' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve session' }));
    await waitFor(() => expect(approveAdminSession).toHaveBeenCalledWith('7'));
  });

  it('requires a return reason and displays the cancellation warning and reason requirement', async () => {
    fetchAdminManagedSessionById.mockResolvedValue(session('PENDING_APPROVAL'));
    const first = renderPage();
    await screen.findByText('PENDING_APPROVAL');
    fireEvent.click(screen.getByRole('button', { name: 'Return to Draft' }));
    let dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return session to Draft' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/reason is required/i);
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'Incomplete lot documents' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return session to Draft' }));
    await waitFor(() => expect(returnAdminSession).toHaveBeenCalledWith('7', 'Incomplete lot documents'));
    first.unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('SCHEDULED'));
    const second = renderPage();
    await screen.findByText('SCHEDULED');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel session' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/cancels active listings and makes held deposits eligible for refund/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel session' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/reason is required/i);
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'Operational issue' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel session' }));
    await waitFor(() => expect(cancelAdminSession).toHaveBeenCalledWith('7', 'Operational issue'));
    second.unmount();
  });

  it('gates monitor, suspend, resume, extend, and cancel controls by session state', async () => {
    fetchAdminManagedSessionById.mockResolvedValue(session('SCHEDULED'));
    const { unmount } = renderPage();
    await screen.findByText('SCHEDULED');
    expect(screen.getByRole('button', { name: 'Join Monitor' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel session' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Extend' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Join Monitor' }));
    await waitFor(() => expect(joinSessionMonitor).toHaveBeenCalledWith('7'));
    expect(screen.getByRole('button', { name: 'Leave Monitor' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Leave Monitor' }));
    await waitFor(() => expect(leaveSessionMonitor).toHaveBeenCalledWith('7'));
    unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('LIVE'));
    const live = renderPage();
    await screen.findAllByText('LIVE');
    expect(screen.getByRole('button', { name: 'Suspend' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Extend' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    const suspendDialog = screen.getByRole('dialog');
    fireEvent.change(within(suspendDialog).getByLabelText('Reason (required)'), { target: { value: 'Safety incident' } });
    fireEvent.click(within(suspendDialog).getByRole('button', { name: 'Suspend live session' }));
    await waitFor(() => expect(suspendAdminSession).toHaveBeenCalledWith('7', 'Safety incident'));
    live.unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('SUSPENDED', '2000-01-01T00:00:00.000Z'));
    const suspended = renderPage();
    await screen.findByText('SUSPENDED');
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    let resumeDialog = screen.getByRole('dialog');
    expect(within(resumeDialog).getByText(/original end time has passed/i)).toBeTruthy();
    fireEvent.click(within(resumeDialog).getByRole('button', { name: 'Resume suspended session' }));
    expect(within(resumeDialog).getByRole('alert').textContent).toMatch(/new end time is required/i);
    fireEvent.change(within(resumeDialog).getByLabelText(/New end time/), { target: { value: '2099-02-01T10:00' } });
    fireEvent.click(within(resumeDialog).getByRole('button', { name: 'Resume suspended session' }));
    await waitFor(() => expect(resumeAdminSession).toHaveBeenCalledWith('7', expect.objectContaining({ newEndTime: new Date('2099-02-01T10:00').toISOString() })));
    suspended.unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('SUSPENDED', futureEnd));
    const suspendedInTime = renderPage();
    await screen.findByText('SUSPENDED');
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    const optionalResume = screen.getByRole('dialog');
    expect(within(optionalResume).getByText(/new end time is optional/i)).toBeTruthy();
    fireEvent.click(within(optionalResume).getByRole('button', { name: 'Resume suspended session' }));
    await waitFor(() => expect(resumeAdminSession).toHaveBeenLastCalledWith('7', { newEndTime: '', reason: '' }));
    suspendedInTime.unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('CLOSED'));
    renderPage();
    await screen.findByText('CLOSED');
    expect(screen.queryByRole('button', { name: 'Join Monitor' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel session' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('validates extensions and refreshes session data after a mutation', async () => {
    fetchAdminManagedSessionById.mockResolvedValue(session('LIVE'));
    renderPage();
    await screen.findAllByText('LIVE');
    fireEvent.click(screen.getByRole('button', { name: 'Extend' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'Traffic disruption' } });
    fireEvent.change(within(dialog).getByLabelText(/New end time/), { target: { value: '2000-01-01T10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Extend session end time' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/future/i);
    fireEvent.change(within(dialog).getByLabelText(/New end time/), { target: { value: '2099-01-03T10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Extend session end time' }));
    await waitFor(() => expect(extendAdminSession).toHaveBeenCalledWith('7', { newEndTime: new Date('2099-01-03T10:00').toISOString(), reason: 'Traffic disruption' }));
    await waitFor(() => expect(fetchAdminManagedSessionById).toHaveBeenCalledTimes(2));
  });

  it('paginates anonymized bids, manually refreshes, and disables polling when the listing or session is not LIVE', async () => {
    const initial = renderPage();
    await screen.findAllByText('LIVE');
    fireEvent.click(screen.getByRole('button', { name: 'Bid history' }));
    expect(await screen.findByText('Anonymous bidder 1')).toBeTruthy();
    expect(screen.queryByText('private-bidder-id')).toBeNull();
    expect(screen.queryByText('private-user-name')).toBeNull();
    expect(pollingSpy.mock.lastCall[1].enabled).toBe(true);
    fetchListingBidHistory.mockResolvedValueOnce({ data: [], summary: { sessionStatus: 'SUSPENDED', listingStatus: 'LIVE' }, pagination });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh bids' }));
    await waitFor(() => expect(fetchListingBidHistory).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(pollingSpy.mock.lastCall[1].enabled).toBe(false));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Bid history pages' })).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fetchListingBidHistory.mock.lastCall[1]).toMatchObject({ page: 2 }));
    initial.unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('SUSPENDED', futureEnd, [listing()]));
    const { unmount } = renderPage();
    await screen.findByText('SUSPENDED');
    fireEvent.click(screen.getByRole('button', { name: 'Bid history' }));
    await screen.findByText('Anonymous bidder 1');
    expect(pollingSpy.mock.lastCall[1].enabled).toBe(false);
    unmount();

    fetchAdminManagedSessionById.mockResolvedValue(session('LIVE', futureEnd, [listing('UNSOLD')]));
    renderPage();
    await screen.findByText('UNSOLD');
    fireEvent.click(screen.getByRole('button', { name: 'Bid history' }));
    await screen.findByText('Anonymous bidder 1');
    expect(pollingSpy.mock.lastCall[1].enabled).toBe(false);
  });

  it('inspects listing release passes and verifies a code', async () => {
    fetchAdminManagedSessionById.mockResolvedValue(session('CLOSED', futureEnd, [listing('PAID')]));
    fetchAdminListingReleasePass.mockResolvedValue({code:'PASS-22', releaseStatus:'ISSUED', issueDate:futureEnd});
    renderPage();
    await screen.findAllByText('PAID');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect release pass' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('PASS-22')).toBeTruthy();
    expect(within(dialog).getByText('ISSUED')).toBeTruthy();
    expect(within(dialog).getByText(new Date(futureEnd).toLocaleString())).toBeTruthy();
    expect(fetchAdminListingReleasePass).toHaveBeenCalledWith('22', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.change(screen.getByLabelText('Release pass code'), { target: { value: 'PASS-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    expect(await screen.findByText(/Release pass verified: PASS-22 · VALID/)).toBeTruthy();
    expect(verifyAdminReleasePassCode).toHaveBeenCalledWith('PASS-22');
  });

  it('flags a pass from another session and clears stale feedback', async () => {
    verifyAdminReleasePassCode.mockResolvedValueOnce({sessionId: 12, listingId: 24, releaseStatus: 'ISSUED'});
    renderPage();
    const input = await screen.findByLabelText('Release pass code');
    fireEvent.change(input, {target: {value: 'RP-123456789ABC'}});
    fireEvent.click(screen.getByRole('button', {name: 'Verify code'}));
    expect(await screen.findByText(/belongs to session #12/)).toBeTruthy();
    expect(screen.queryByText(/Release pass verified/)).toBeNull();
    fireEvent.change(input, {target: {value: ''}});
    expect(screen.queryByText(/belongs to session/)).toBeNull();
  });

  it('shows nested usernames and formats ledger amounts in EGP', async () => {
    fetchAdminSessionParticipations.mockResolvedValueOnce({
      data: [{ bidderId: '10', bidder: { username: 'bidder_defaulted' },
        refundStatus: 'FORFEITED', payment: { amount: '5000.00' } }],
      pagination: null,
    });
    renderPage();
    const row = (await screen.findByText('bidder_defaulted')).closest('tr');
    expect(within(row).getByText('EGP 5,000.00')).toBeTruthy();
  });

  it('handles null payments, loads receipts on demand, and discloses eligible-only simulated refunds', async () => {
    renderPage();
    expect(await screen.findByText('bidder1')).toBeTruthy();
    expect(screen.getByText('bidder1').closest('tr').textContent).toContain('—');
    expect(screen.getAllByRole('button', { name: 'Refund Deposit' })).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'View Receipt' })[0]);
    const receiptDialog = await screen.findByRole('dialog');
    expect(await within(receiptDialog).findByText('SIM-91')).toBeTruthy();
    expect(fetchAdminPaymentReceipt).toHaveBeenCalledWith('91', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    fireEvent.click(within(receiptDialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refund Deposit' }));
    const refundDialog = screen.getByRole('dialog');
    expect(within(refundDialog).getByText(/Simulated ledger refund \(updates application ledger only/)).toBeTruthy();
    fireEvent.click(within(refundDialog).getByRole('button', { name: 'Confirm simulated ledger refund' }));
    await waitFor(() => expect(refundSessionDeposit).toHaveBeenCalledWith('7', '2', ''));
  });
});

it('opens the selected history, refreshes on repeat and respects closed listings', async () => {
  fetchAdminManagedSessionById.mockResolvedValue(session('CLOSED', futureEnd, [listing('DEFAULTED')]));
  fetchListingBidHistory.mockResolvedValue({
    data: [{bidAmount:'112500',bidTimestamp:'2026-12-09T14:00:00Z'}],
    summary:{bidCount:1,highestBidAmount:'112500',minimumNextBid:'115000'},pagination:null
  });
  renderPage();
  const button = await screen.findByRole('button', {name:'Bid history'});
  expect(screen.queryByText('Inspect release pass')).toBeNull();
  fireEvent.click(button);
  await screen.findByText(new Date('2026-12-09T14:00:00Z').toLocaleString());
  expect(document.activeElement.id).toBe('bid-history-title');
  expect(screen.getByText(/· 1 bid$/)).toBeTruthy();
  expect(screen.queryByText(/Next minimum/)).toBeNull();
  fireEvent.click(button);
  await waitFor(() => expect(fetchListingBidHistory).toHaveBeenCalledTimes(2));
});
