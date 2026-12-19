import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicAuctionsPage } from './PublicAuctionsPage.jsx';

vi.mock('../api/auctions.js', () => ({
  fetchPublicSessions: vi.fn(),
}));

import { fetchPublicSessions } from '../api/auctions.js';

describe('PublicAuctionsPage', () => {
  afterEach(() => vi.clearAllMocks());

  it('shows paginated sessions and labels the page-local filter', async () => {
    fetchPublicSessions.mockResolvedValue({
      data: [
        { sessionId: '21', sessionType: 'SINGLE_VEHICLES', sessionStatus: 'SCHEDULED', startTime: '2026-12-20T10:00:00Z', endTime: '2026-12-20T12:00:00Z', depositAmount: '100.00', listings: [{ listingId: '31', lotId: '41', lotType: 'SINGLE', listingStatus: 'SCHEDULED', startingPrice: '500.00' }] },
      ],
      pagination: { page: 1, limit: 12, totalItems: 13, totalPages: 2, hasNextPage: true, hasPrevPage: false },
    });
    render(<MemoryRouter><PublicAuctionsPage /></MemoryRouter>);

    expect((await screen.findByRole('link', { name: 'Auction session 21' })).getAttribute('href')).toBe('/auctions/21');
    expect(screen.getByRole('link', { name: 'View listing' }).getAttribute('href')).toBe('/listings/31');
    expect(screen.getByText(/Search auctions on this page/)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'closed' } });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Auction session 21' })).toBeNull());
    expect(fetchPublicSessions).toHaveBeenCalledTimes(1);
  });
});
