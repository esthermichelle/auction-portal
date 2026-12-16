import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { buildAuditLogsParams } from '../api/audit.js';
import { AuditLogsPage } from './AuditLogsPage.jsx';

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

const USER_LOG = {
  logId: '1',
  logType: 'USER',
  actorType: 'ADMIN',
  actionType: 'APPROVE_BIDDER_VERIFICATION',
  actionTimestamp: '2026-01-10T10:00:00.000Z',
  actionDescription: 'Documents verified',
  adminId: '1',
  actorAdmin: {
    userId: '1',
    email: 'admin@example.com',
    username: 'admin_user',
    fname: 'Portal',
    minit: null,
    lname: 'Admin',
    department: 'IT',
  },
  userLog: {
    targetUserId: '42',
    previousAccountStatus: 'ACTIVE',
    newAccountStatus: 'ACTIVE',
    targetUser: {
      userId: '42',
      email: 'bidder42@example.com',
      username: 'bidder42',
      userRole: 'BIDDER',
      accountStatus: 'ACTIVE',
    },
  },
  sessionLog: null,
};

const SESSION_LOG = {
  logId: '2',
  logType: 'SESSION',
  actorType: 'SYSTEM',
  actionType: 'OPEN_SESSION',
  actionTimestamp: '2026-01-11T09:00:00.000Z',
  actionDescription: 'Session opened',
  adminId: null,
  actorAdmin: null,
  userLog: null,
  sessionLog: {
    sessionId: '5',
    previousSessionStatus: 'SCHEDULED',
    newSessionStatus: 'LIVE',
    session: {
      sessionId: '5',
      sessionType: 'SINGLE_VEHICLES',
      sessionStatus: 'LIVE',
      sellerId: '3',
      startTime: '2026-01-11T09:00:00.000Z',
      endTime: '2026-01-12T09:00:00.000Z',
    },
  },
};

function listBody(data, overrides = {}) {
  return {
    data,
    pagination: {
      page: 1,
      limit: 20,
      totalItems: data.length,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
      ...overrides,
    },
  };
}

function installFetch({ list = [], detail = USER_LOG, listResponder } = {}) {
  const fetchMock = vi.fn(async (rawUrl) => {
    const url = new URL(rawUrl, 'http://localhost');
    if (url.pathname === '/api/audit-logs') {
      if (listResponder) return listResponder(url);
      return jsonResponse(200, listBody(list));
    }
    if (url.pathname.startsWith('/api/audit-logs/')) {
      return jsonResponse(200, { auditLog: detail });
    }
    return jsonResponse(404, { error: 'not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('audit query builder', () => {
  it('omits empty filters and converts dates to ISO timestamps', () => {
    expect(
      buildAuditLogsParams({
        page: 2,
        limit: 20,
        logType: '',
        actorType: 'SYSTEM',
        from: '2026-01-01T10:00',
      }),
    ).toEqual({
      page: '2',
      limit: '20',
      actorType: 'SYSTEM',
      from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
    });
  });
});

describe('AuditLogsPage', () => {
  beforeEach(() => setCsrfToken('csrf-admin'));
  afterEach(() => setCsrfToken(null));

  it('renders USER and SESSION rows with actor and derived target', async () => {
    installFetch({ list: [USER_LOG, SESSION_LOG] });
    render(<AuditLogsPage />);

    await waitFor(() => expect(screen.getByText('APPROVE_BIDDER_VERIFICATION')).toBeTruthy());
    expect(screen.getByText('admin@example.com')).toBeTruthy();
    expect(screen.getByText('bidder42@example.com')).toBeTruthy();
    expect(screen.getByText('System')).toBeTruthy();
    expect(screen.getByText('Session 5')).toBeTruthy();
    expect(screen.getByText(/2 total/i)).toBeTruthy();
  });

  it('sends filters to the server and resets to page 1', async () => {
    const fetchMock = installFetch({
      listResponder: (url) =>
        jsonResponse(
          200,
          listBody([], {
            page: Number(url.searchParams.get('page') ?? 1),
          }),
        ),
    });
    render(<AuditLogsPage />);
    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/actor type/i), {
      target: { value: 'SYSTEM' },
    });

    await waitFor(() => {
      const calls = fetchMock.mock.calls
        .map((c) => String(c[0]))
        .filter((u) => u.includes('/api/audit-logs'));
      expect(calls.some((u) => u.includes('actorType=SYSTEM'))).toBe(true);
      expect(calls[calls.length - 1]).toContain('page=1');
    });
  });

  it('paginates using hasNextPage / hasPrevPage and totalItems', async () => {
    installFetch({
      listResponder: (url) => {
        const page = Number(url.searchParams.get('page') ?? 1);
        if (page === 1) {
          return jsonResponse(200, listBody([USER_LOG], {
            page: 1,
            totalItems: 41,
            totalPages: 3,
            hasNextPage: true,
            hasPrevPage: false,
          }));
        }
        return jsonResponse(200, listBody([SESSION_LOG], {
          page: 2,
          totalItems: 41,
          totalPages: 3,
          hasNextPage: true,
          hasPrevPage: true,
        }));
      },
    });
    render(<AuditLogsPage />);

    await waitFor(() => expect(screen.getByText('APPROVE_BIDDER_VERIFICATION')).toBeTruthy());
    const prev = screen.getByRole('button', { name: /previous/i });
    const next = screen.getByRole('button', { name: /^next$/i });
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(screen.getByText(/41 total/i)).toBeTruthy();

    fireEvent.click(next);
    await waitFor(() => expect(screen.getByText('OPEN_SESSION')).toBeTruthy());
    expect(screen.getByText(/Page 2 of 3/i)).toBeTruthy();
    expect(prev.disabled).toBe(false);
  });

  it('opens details from the { auditLog } envelope with previous/new status', async () => {
    installFetch({ list: [USER_LOG], detail: USER_LOG });
    render(<AuditLogsPage />);

    await waitFor(() => expect(screen.getByText('APPROVE_BIDDER_VERIFICATION')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /view details for log 1/i }));

    await waitFor(() => expect(screen.getByText('Documents verified')).toBeTruthy());
    expect(screen.getByText('Previous account status')).toBeTruthy();
    expect(screen.getByText('New account status')).toBeTruthy();
    expect(screen.getByText('bidder42')).toBeTruthy();
    expect(screen.getByLabelText(/audit log details/i)).toBeTruthy();
  });

  it('shows an empty state when there are no logs', async () => {
    installFetch({ list: [] });
    render(<AuditLogsPage />);

    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());
  });

  it('shows an error state with retry when the list request fails', async () => {
    installFetch({
      listResponder: () => jsonResponse(500, { error: 'Internal server error' }),
    });
    render(<AuditLogsPage />);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Could not load|Internal/i));
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });

  it('shows a 404 message inside the drawer for a missing detail', async () => {
    const fetchMock = vi.fn(async (rawUrl) => {
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/audit-logs') return jsonResponse(200, listBody([USER_LOG]));
      return jsonResponse(404, { error: 'Audit log not found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AuditLogsPage />);

    await waitFor(() => expect(screen.getByText('APPROVE_BIDDER_VERIFICATION')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /view details for log 1/i }));

    await waitFor(() => expect(screen.getAllByText(/Audit log not found/i).length).toBeGreaterThan(0));
  });
});
