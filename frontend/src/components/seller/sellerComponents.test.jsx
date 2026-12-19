import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SellerLotsTab } from './SellerLotsTab.jsx';
import { SellerSessionsTab } from './SellerSessionsTab.jsx';
import { PendingApprovalsTab } from './PendingApprovalsTab.jsx';
import { LotFormModal } from './LotFormModal.jsx';
import { ItemEditModal } from './ItemEditModal.jsx';
import { ReleasePassesTab } from './ReleasePassesTab.jsx';
import * as sellerApi from '../../api/seller.js';
import { resetSellerMock } from '../../api/sellerMock.js';

const api = vi.hoisted(() => ({ resetSellerMock: vi.fn(), approveListingWinner: vi.fn(), rejectListingWinner: vi.fn() }));
vi.mock('../../api/seller.js', () => ({ ...api, toDatetimeLocalValue: (value) => value || '', fromDatetimeLocalValue: (value) => value || null, deleteSellerItem: vi.fn(), deleteSellerLot: vi.fn(), fetchManagedSessions: vi.fn(async () => []), fetchStorageSites: vi.fn(async () => [{ yardId: '1', yardName: 'Cairo Yard' }]), fetchGovernmentBodies: vi.fn(async () => [{ bodyId: '9', bodyName: 'Customs' }]), updateSellerLotYard: vi.fn(), createSellerLot: vi.fn(async (payload) => payload), createSellerSession: vi.fn(async (payload) => ({ ...payload, sessionId: 'S-2' })), updateSellerSession: vi.fn(), validateLotForm: () => ({}), validateItemForm: () => ({}), addItemToSellerLot: vi.fn(), updateSellerItem: vi.fn(), attachLotToSession: vi.fn(), fetchSellerLots: vi.fn(async () => []), isLotCompatibleWithSession: (lotType, sessionType) => sessionType === 'SINGLE_VEHICLES' ? lotType === 'SINGLE' : ['BULK', 'SCRAP'].includes(lotType), validateListingPricing: () => ({}), updateDraftListing: vi.fn(), deleteSellerSession: vi.fn(), removeLotFromSession: vi.fn(), submitSellerSession: vi.fn(), issueListingReleasePass: vi.fn(async () => ({ releasePassId: 'P-1', releasePassCode: 'RP-123456789ABC' })), verifyReleasePassCode: vi.fn(async () => ({ lotId: 'L-1', winnerBidderId: 'B-1', releasePassCode: 'RP-123456789ABC' })), fetchListingReleasePass: vi.fn(async () => null), isSellerMockMode: () => false, approveListingWinner: api.approveListingWinner, rejectListingWinner: api.rejectListingWinner, formatDateTime: () => 'Today' }));

const lots = [{ lotId: 'L-1', lotType: 'SINGLE', lotStatus: 'AVAILABLE', storageSite: { yardId: '1', yardName: 'Cairo Yard', location: 'Cairo' }, items: [{ itemId: 'I-1', description: 'Toyota Corolla', chassisNumber: 'ABC-1' }] }];
const sessions = [{ sessionId: 'S-1', sessionType: 'SINGLE_VEHICLES', sessionStatus: 'DRAFT', depositAmount: 100, startTime: new Date().toISOString(), listings: [{ listingId: 'X-1', lotId: 'L-1', lotType: 'SINGLE', startingPrice: 200, minBidIncrement: 10, listingStatus: 'SCHEDULED' }] }];

beforeEach(() => { resetSellerMock(); api.resetSellerMock(); });
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('seller dashboard components', () => {
  it('keeps edit and assignment but only allows whole-lot deletion for a single vehicle', () => {
    render(<SellerLotsTab lots={lots} sessions={[]} />);
    expect(screen.queryByRole('button', { name: 'Add item' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Assign / Re-list to Session' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete lot' }));
    expect(screen.getByRole('dialog').textContent).toContain('Delete lot #L-1 and its vehicle (Toyota Corolla)?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sellerApi.deleteSellerLot).not.toHaveBeenCalled();
    expect(sellerApi.deleteSellerItem).not.toHaveBeenCalled();
  });

  it.each(['BULK', 'SCRAP'])('retains item controls for available %s lots', (lotType) => {
    const items = [1, 2, 3].map(itemId => ({itemId, description: 'Item ' + itemId}));
    render(<SellerLotsTab lots={[{ ...lots[0], lotType, items }]} sessions={[]} />);
    expect(screen.getByRole('button', { name: 'Add item' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(3);
  });

  it('shows the schedule, deposit and lot contents before pricing', async () => {
    sellerApi.fetchSellerLots.mockResolvedValueOnce(lots);
    render(<SellerSessionsTab sessions={[{ ...sessions[0], listings: [] }]} />);
    expect(screen.getByText('Starts')).toBeTruthy();
    expect(screen.getByText('Ends')).toBeTruthy();
    expect(screen.getByText('EGP 100')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByText('Attach available lot'));
    const option = await screen.findByRole('option', { name: /Toyota Corolla/ });
    fireEvent.change(screen.getByLabelText('Available lot'), { target: { value: option.value } });
    expect(screen.getByRole('dialog').textContent).toContain('Session #S-1');
    expect(screen.getByText('Toyota Corolla')).toBeTruthy();
    expect(screen.getByLabelText('Starting price (EGP)')).toBeTruthy();
  });

  it('shows inventory and filters by lot type', () => {
    render(<SellerLotsTab lots={lots} sessions={[]} />);
    expect(screen.getByText('Toyota Corolla')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Lot type'), { target: { value: 'SCRAP' } });
    expect(screen.getByText('No lots match these filters.')).toBeTruthy();
  });

  it('shows draft listing controls and disables submit only for empty sessions', () => {
    render(<SellerSessionsTab sessions={sessions} />);
    expect(screen.getByText('Submit for Admin Approval').disabled).toBe(false);
    expect(screen.getByText('Attach available lot')).toBeTruthy();
  });

  it('opens a winner decision confirmation with the returned-lot notice', () => {
    const closed = [{ ...sessions[0], sessionStatus: 'CLOSED', listings: [{ ...sessions[0].listings[0], listingStatus: 'PENDING_APPROVAL', approvalStatus: 'PENDING', winningPrice: 250, winnerBidderId: 'B-1' }] }];
    render(<PendingApprovalsTab sessions={closed} lots={lots} />);
    fireEvent.click(screen.getByText('Reject Winner'));
    expect(screen.getByText(/returns this lot to AVAILABLE/)).toBeTruthy();
  });

  it('submits lot item type, numeric engine CC, and null optional body ID', async () => {
    render(<LotFormModal open onClose={() => {}} />);
    await waitFor(() => expect(screen.getByLabelText('Storage yard').value).toBe('1'));
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Vehicle' } });
    fireEvent.change(screen.getByLabelText('Chassis number'), { target: { value: 'CH-123' } });
    fireEvent.change(screen.getByLabelText('Engine CC'), { target: { value: '1600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create lot' }));
    await waitFor(() => expect(sellerApi.createSellerLot).toHaveBeenCalled());
    expect(sellerApi.createSellerLot.mock.calls[0][0].items[0]).toMatchObject({
      itemType: 'CAR', engineCc: 1600, bodyId: null,
    });
  });

  it('sends numeric engine CC and explicit nulls for cleared item values', async () => {
    render(<ItemEditModal open onClose={() => {}} lot={lots[0]} item={{
      itemId: 'I-1', description: 'Toyota Corolla', chassisNumber: 'ABC-1',
      engineCc: 1600, photoUrl: 'https://example.com/car.jpg', condition: 'Good', bodyId: '9',
    }} />);
    fireEvent.change(screen.getByLabelText('Photo URL'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Condition'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Government body (optional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save item' }));
    await waitFor(() => expect(sellerApi.updateSellerItem).toHaveBeenCalled());
    expect(sellerApi.updateSellerItem.mock.calls[0][1]).toMatchObject({
      engineCc: 1600, photoUrl: null, condition: null, bodyId: null,
    });
  });

  it('filters incompatible draft sessions and preselects the assigned lot', async () => {
    sellerApi.fetchSellerLots.mockResolvedValue(lots);
    const drafts = [
      { sessionId: 'BULK-DRAFT', sessionType: 'BULK_AND_SCRAP', sessionStatus: 'DRAFT', listings: [] },
      { sessionId: 'SINGLE-DRAFT', sessionType: 'SINGLE_VEHICLES', sessionStatus: 'DRAFT', listings: [] },
    ];
    render(<SellerLotsTab lots={lots} sessions={drafts} />);
    fireEvent.click(screen.getByRole('button', { name: 'Assign / Re-list to Session' }));
    const sessionSelect = screen.getByLabelText('Draft session');
    expect(Array.from(sessionSelect.options).map((option) => option.value)).toEqual(['', 'SINGLE-DRAFT']);
    fireEvent.change(sessionSelect, { target: { value: 'SINGLE-DRAFT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set pricing and assign' }));
    await waitFor(() => expect(screen.getByLabelText('Available lot').value).toBe('L-1'));
  });

  it('uses ConfirmDialog for lot deletion instead of window.confirm', () => {
    const confirm = vi.spyOn(window, 'confirm');
    render(<SellerLotsTab lots={lots} sessions={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete lot' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('shows pending and issued passes, issues a pass, and verifies a code', async () => {
    const paidSessions = [{ sessionId: 'S-3', listings: [
      { listingId: 'PENDING', lotId: 'L-2', lotType: 'SINGLE', listingStatus: 'PAID', winningPrice: 100, winnerBidderId: 'B-2' },
      { listingId: 'ISSUED', lotId: 'L-1', lotType: 'SINGLE', listingStatus: 'PAID', winningPrice: 200, winnerBidderId: 'B-1' },
    ] }];
    render(<ReleasePassesTab sessions={paidSessions} lots={lots} passByListing={{
      PENDING: { status: 'missing' },
      ISSUED: { releasePassCode: 'RP-123456789ABC', issueDate: '2026-01-01T10:00:00Z', lot: lots[0] },
    }} />);
    expect(screen.getByText('#PENDING')).toBeTruthy();
    expect(screen.getByText('RP-123456789ABC')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Issue Release Pass' }));
    fireEvent.click(screen.getByRole('button', { name: 'Issue pass' }));
    await waitFor(() => expect(sellerApi.issueListingReleasePass).toHaveBeenCalledWith('PENDING'));
    fireEvent.change(screen.getByLabelText('Pass code'), { target: { value: 'RP-123456789ABC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(screen.getByText(/Verified: RP-123456789ABC/)).toBeTruthy());
  });
});
