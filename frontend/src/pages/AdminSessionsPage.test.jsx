import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminSessionsPage } from './AdminSessionsPage.jsx';

vi.mock('../api/adminSessions.js', () => ({
  fetchAdminManagedSessions: vi.fn(),
}));

import { fetchAdminManagedSessions } from '../api/adminSessions.js';

const pagination = {
  page: 1,
  limit: 20,
  totalItems: 21,
  totalPages: 2,
  hasNextPage: true,
  hasPrevPage: false,
};

const sessions = [
  { sessionId: '10', status: 'LIVE', startTime: '2030-01-01T10:00:00Z', endTime: '2030-01-01T11:00:00Z', listingCount: 3 },
  { sessionId: '11', status: 'PENDING_APPROVAL', startTime: null, endTime: null, listingCount: 1 },
  { sessionId: '12', status: 'CLOSED', startTime: null, endTime: null, listingCount: 0 },
];

beforeEach(() => {
  vi.clearAllMocks();
  fetchAdminManagedSessions.mockResolvedValue({ data: sessions, pagination });
});

function renderPage() {
  return render(<MemoryRouter><AdminSessionsPage /></MemoryRouter>);
}

describe('AdminSessionsPage', () => {
  it('shows a loading state while the server page is pending', async () => {
    let resolvePage;
    fetchAdminManagedSessions.mockReturnValueOnce(new Promise((resolve) => { resolvePage = resolve; }));
    renderPage();
    expect(screen.getByRole('status').textContent).toContain('Loading sessions');
    await act(async () => resolvePage({ data: sessions, pagination }));
    expect(await screen.findByText('Session #10')).toBeTruthy();
  });

  it('renders priority statuses and links each session to its detail route', async () => {
    renderPage();
    expect((await screen.findAllByRole('link', { name: 'Manage session' }))[0].getAttribute('href')).toBe('/admin/sessions/10');
    expect(screen.getAllByText('LIVE').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PENDING APPROVAL').length).toBeGreaterThan(1);
    expect(screen.getByText(/manually/i)).toBeTruthy();
    expect(screen.getByText(/21 total/)).toBeTruthy();
  });

  it('filters the loaded page by status and preserves server pagination', async () => {
    renderPage();
    await screen.findByText('Session #10');
    fireEvent.change(screen.getByLabelText('Filter current page by status'), { target: { value: 'CLOSED' } });
    expect(screen.queryByText('Session #10')).toBeNull();
    expect(screen.getByText('Session #12')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fetchAdminManagedSessions.mock.lastCall[0]).toMatchObject({ page: 2, limit: 20 }));
  });

  it('supports manual refresh and independent loading, error, and empty states', async () => {
    renderPage();
    await screen.findByText('Session #10');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(fetchAdminManagedSessions).toHaveBeenCalledTimes(2));

    fetchAdminManagedSessions.mockRejectedValueOnce({ status: 500, message: 'Session service unavailable' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Session service unavailable');

    fetchAdminManagedSessions.mockResolvedValueOnce({ data: [], pagination: { ...pagination, totalItems: 0, totalPages: 1, hasNextPage: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('No sessions match this page filter.')).toBeTruthy();
  });
});
