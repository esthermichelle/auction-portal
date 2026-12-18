import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BrowseAuctions } from './BrowseAuctions.jsx';
import { BidModal } from './BidModal.jsx';
import { DepositsTab } from './DepositsTab.jsx';
import { WinsPaymentsTab } from './WinsPaymentsTab.jsx';
import { ReleasePassesTab } from './ReleasePassesTab.jsx';
import { MemoryRouter } from 'react-router-dom';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bidder component regressions', () => {
  it('shows a legitimate zero deposit as 0, not a dash', () => {
    render(
      <MemoryRouter>
        <BrowseAuctions
        sessions={[{
          sessionId: 'S1', title: 'Zero deposit session', authority: 'A', location: 'L',
          status: 'OPEN', depositRequired: 0, depositStatus: null, registered: true, items: [],
        }]}
        loading={false}
        error=""
        search=""
        statusFilter="ALL"
        onSearchChange={vi.fn()}
        onStatusChange={vi.fn()}
        eligibilityBySession={{}}
        userEligible
        onRegisterRequest={vi.fn()}
        onBidRequest={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('gives unknown deposit statuses a neutral style, not the refunded style', () => {
    const { container } = render(
      <DepositsTab
        deposits={[{ depositId: 'D1', sessionId: 'S1', reference: 'R1', amount: 10, status: 'MYSTERY', lastUpdated: '2026-01-01T00:00:00Z' }]}
        loading={false}
        error=""
      />,
    );
    expect(screen.getByText('MYSTERY')).toBeTruthy();
    expect(container.querySelector('.badge--deposit-refunded')).toBeNull();
    expect(container.querySelector('.badge--neutral')).toBeTruthy();
  });

  it('does not label a live release pass as simulated', () => {
    vi.stubEnv('VITE_BIDDER_MOCK', 'false');
    render(
      <ReleasePassesTab
        passes={[{
          verificationCode: 'PASS-1', itemTitle: 'Item', sessionTitle: 'Session',
          issuingAuthority: 'Authority', pickupLocation: 'Depot',
          passNumber: 1, issueDate: '2026-01-01T00:00:00Z',
          expirationDate: '2026-02-01T00:00:00Z', status: 'ACTIVE',
        }]}
        loading={false}
        error=""
      />,
    );
    expect(screen.getByText('Present this pass at pickup with valid ID.')).toBeTruthy();
    expect(screen.queryByText('This is a simulated release pass.')).toBeNull();
  });

  it('renders a Rejected badge and no Pay Now for a rejected win', () => {
    render(
      <WinsPaymentsTab
        wins={[{
          winId: 'W1', itemTitle: 'Rejected lot', sessionTitle: 'Session',
          sellerApproval: 'REJECTED', paymentStatus: 'PENDING',
          winningBid: 100, depositApplied: 0, balanceDue: 100,
          paymentDeadline: '2026-01-01T00:00:00Z',
        }]}
        loading={false}
        error=""
        onPayRequest={vi.fn()}
      />,
    );
    expect(screen.getByText('Rejected', { selector: '.badge' })).toBeTruthy();
    expect(screen.queryByText('Pending approval')).toBeNull();
    expect(screen.queryByText('Pay Now')).toBeNull();
  });

  it('labels an ELIGIBLE deposit as eligible for refund', () => {
    render(
      <DepositsTab
        deposits={[{ depositId: 'D1', sessionId: 'S1', reference: 'R1', amount: 10, status: 'ELIGIBLE', lastUpdated: '2026-01-01T00:00:00Z' }]}
        loading={false}
        error=""
      />,
    );
    expect(
      screen.getByText('Eligible for refund', { selector: '.badge' }),
    ).toBeTruthy();
  });

  it('explains why registration is disabled on a dealer-only session', () => {
    const reason = 'This session is restricted to DEALER bidders.';
    render(
      <MemoryRouter>
        <BrowseAuctions
        sessions={[{
          sessionId: 'S1', title: 'Dealer only', authority: 'A', location: 'L',
          status: 'OPEN', depositRequired: 100, depositStatus: null, registered: false, items: [],
        }]}
        loading={false}
        error=""
        search=""
        statusFilter="ALL"
        onSearchChange={vi.fn()}
        onStatusChange={vi.fn()}
        eligibilityBySession={{ S1: { eligible: false, checks: [{ key: 'bidderType', passed: false, reason }] } }}
        userEligible
        onRegisterRequest={vi.fn()}
        onBidRequest={vi.fn()}
        />
      </MemoryRouter>,
    );
    const button = screen.getByText('Register for this session');
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('title')).toBe(reason);
    expect(screen.getByText(reason)).toBeTruthy();
  });

  it('explains that registration is required before bidding', () => {
    render(
      <MemoryRouter>
        <BrowseAuctions
        sessions={[{
          sessionId: 'S1', title: 'Open session', authority: 'A', location: 'L',
          status: 'OPEN', depositRequired: 100, depositStatus: null, registered: false,
          items: [{
            listingId: 'L1', itemId: 'L1', lotNumber: 'Lot #1', title: 'Lot',
            category: 'General', condition: 'Good', startingPrice: 100,
            minBidIncrement: 10, highestBid: 0, bidCount: 0, isUserHighest: false,
          }],
        }]}
        loading={false}
        error=""
        search=""
        statusFilter="ALL"
        onSearchChange={vi.fn()}
        onStatusChange={vi.fn()}
        eligibilityBySession={{ S1: { eligible: true, checks: [] } }}
        userEligible
        onRegisterRequest={vi.fn()}
        onBidRequest={vi.fn()}
        />
      </MemoryRouter>,
    );
    const button = screen.getByText('Place bid');
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('title')).toBe(
      'Register for this session before placing a bid.',
    );
  });

  it('marks only the selected release pass as the print target', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    vi.stubGlobal('requestAnimationFrame', (callback) => {
      callback();
      return 1;
    });
    const pass = (code, number) => ({
      verificationCode: code,
      itemTitle: `Item ${number}`,
      sessionTitle: 'Session',
      issuingAuthority: 'Authority',
      pickupLocation: 'Depot',
      passNumber: number,
      issueDate: '2026-01-01T00:00:00Z',
      expirationDate: '2026-02-01T00:00:00Z',
      status: 'ACTIVE',
    });
    const { container } = render(
      <ReleasePassesTab passes={[pass('PASS-1', 1), pass('PASS-2', 2)]} loading={false} error="" />,
    );
    const printButtons = screen.getAllByText('Print');
    fireEvent.click(printButtons[1]);
    const cards = container.querySelectorAll('.release-pass');
    expect(cards[0].classList.contains('is-print-target')).toBe(false);
    expect(cards[1].classList.contains('is-print-target')).toBe(true);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  describe('BidModal', () => {
    const listing = {
      listingId: 'L1',
      title: 'Test lot',
      startingPrice: 100,
      minBidIncrement: 10,
      highestBid: 0,
      isUserHighest: false,
    };

    function renderBidModal(props = {}) {
      return render(
        <BidModal
          open
          onClose={vi.fn()}
          listing={listing}
          onSubmit={vi.fn()}
          submitting={false}
          error=""
          {...props}
        />,
      );
    }

    it('rejects an empty amount instead of treating it as zero', () => {
      const onSubmit = vi.fn();
      renderBidModal({ onSubmit });
      fireEvent.click(screen.getByText('Submit bid'));
      expect(screen.getByText('Enter a numeric bid amount.')).toBeTruthy();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('rejects amounts with more than two decimal places', () => {
      const onSubmit = vi.fn();
      renderBidModal({ onSubmit });
      fireEvent.change(screen.getByLabelText(/bid amount/i), {
        target: { value: '100.123' },
      });
      // Bypass native step validation so the JS guard is exercised.
      fireEvent.submit(screen.getByText('Submit bid').closest('form'));
      expect(screen.getByText(/at most two decimal places/)).toBeTruthy();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('disables the self-outbid checkbox while submitting', () => {
      renderBidModal({ submitting: true, requireSelfOutbidConfirm: true });
      expect(
        screen.getByLabelText(/increasing my own highest bid/i).disabled,
      ).toBe(true);
    });

    it('requires confirmation when the server flags a self-outbid', () => {
      const onSubmit = vi.fn();
      renderBidModal({
        onSubmit,
        requireSelfOutbidConfirm: true,
        listing: { ...listing, isUserHighest: false },
      });
      const checkbox = screen.getByLabelText(/increasing my own highest bid/i);
      fireEvent.change(screen.getByLabelText(/bid amount/i), {
        target: { value: '100' },
      });
      fireEvent.click(checkbox);
      fireEvent.click(screen.getByText('Submit bid'));
      expect(onSubmit).toHaveBeenCalledWith(100, { confirmSelfOutbid: true });
    });
  });
});
