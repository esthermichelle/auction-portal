import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrowseAuctions } from './BrowseAuctions.jsx';
import { DepositsTab } from './DepositsTab.jsx';
import { ReleasePassesTab } from './ReleasePassesTab.jsx';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bidder component regressions', () => {
  it('shows a legitimate zero deposit as 0, not a dash', () => {
    render(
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
      />,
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
});
