import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SellerLotsTab } from './SellerLotsTab.jsx';
import { SellerSessionsTab } from './SellerSessionsTab.jsx';
import { PendingApprovalsTab } from './PendingApprovalsTab.jsx';
import { resetSellerMock } from '../../api/sellerMock.js';

const api = vi.hoisted(() => ({ resetSellerMock: vi.fn(), approveListingWinner: vi.fn(), rejectListingWinner: vi.fn() }));
vi.mock('../../api/seller.js', () => ({ ...api, deleteSellerItem: vi.fn(), deleteSellerLot: vi.fn(), fetchManagedSessions: vi.fn(async () => []), fetchStorageSites: vi.fn(async () => []), updateSellerLotYard: vi.fn(), createSellerLot: vi.fn(), createSellerSession: vi.fn(), updateSellerSession: vi.fn(), validateLotForm: () => ({}), addItemToSellerLot: vi.fn(), updateSellerItem: vi.fn(), attachLotToSession: vi.fn(), fetchSellerLots: vi.fn(async () => []), isLotCompatibleWithSession: () => true, validateListingPricing: () => ({}), updateDraftListing: vi.fn(), deleteSellerSession: vi.fn(), removeLotFromSession: vi.fn(), submitSellerSession: vi.fn(), approveListingWinner: api.approveListingWinner, rejectListingWinner: api.rejectListingWinner, formatDateTime: () => 'Today' }));

const lots = [{ lotId: 'L-1', lotType: 'SINGLE', lotStatus: 'AVAILABLE', storageSite: { yardId: '1', yardName: 'Cairo Yard', location: 'Cairo' }, items: [{ itemId: 'I-1', description: 'Toyota Corolla', chassisNumber: 'ABC-1' }] }];
const sessions = [{ sessionId: 'S-1', sessionType: 'SINGLE_VEHICLES', sessionStatus: 'DRAFT', depositAmount: 100, startTime: new Date().toISOString(), listings: [{ listingId: 'X-1', lotId: 'L-1', lotType: 'SINGLE', startingPrice: 200, minBidIncrement: 10, listingStatus: 'SCHEDULED' }] }];

beforeEach(() => { resetSellerMock(); api.resetSellerMock(); });
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('seller dashboard components', () => {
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
});
