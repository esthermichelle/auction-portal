import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../api/client.js';
import { buildAuditLogsParams } from '../api/audit.js';
import { AuditLogsPage } from './AuditLogsPage.jsx';

function renderAuditPage() {
  return render(<MemoryRouter><AuditLogsPage /></MemoryRouter>);
}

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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function listCallUrls(fetchMock) {
  return fetchMock.mock.calls
    .map((c) => new URL(String(c[0]), 'http://localhost'))
    .filter((u) => u.pathname === '/api/audit-logs')
    .map((u) => u.toString());
}

/** First list request resolves immediately; later list/detail requests stay pending. */
function installDeferredFetch({ list = [USER_LOG] } = {}) {
  const pendingLists = [];
  const pendingDetails = [];
  let firstList = true;
  const fetchMock = vi.fn((rawUrl) => {
    const url = new URL(rawUrl, 'http://localhost');
    if (url.pathname === '/api/audit-logs') {
      if (firstList) {
        firstList = false;
        return Promise.resolve(
          jsonResponse(
            200,
            listBody(list, {
              page: 1,
              totalItems: 41,
              totalPages: 3,
              hasNextPage: true,
              hasPrevPage: false,
            }),
          ),
        );
      }
      const d = deferred();
      pendingLists.push(d);
      return d.promise;
    }
    if (url.pathname.startsWith('/api/audit-logs/')) {
      const d = deferred();
      pendingDetails.push(d);
      return d.promise;
    }
    return Promise.resolve(jsonResponse(404, { error: 'not found' }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, pendingLists, pendingDetails };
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
    renderAuditPage();

    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );
    expect(screen.getByText('admin@example.com')).toBeTruthy();
    expect(screen.getByText('bidder42@example.com')).toBeTruthy();
    expect(screen.getByText('System')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Session 5' }).getAttribute('href')).toBe('/admin/sessions/5');
    expect(screen.getByRole('link', { name: 'bidder42@example.com' }).getAttribute('href')).toBe('/admin/users');
    expect(screen.getByText(/2 total/i)).toBeTruthy();
  });

  it('sends applied filters to the server and resets to page 1', async () => {
    const fetchMock = installFetch({
      listResponder: (url) => {
        const page = Number(url.searchParams.get('page') ?? 1);
        return jsonResponse(
          200,
          listBody([], {
            page,
            totalItems: 41,
            totalPages: 3,
            hasNextPage: page < 3,
            hasPrevPage: page > 1,
          }),
        );
      },
    });
    renderAuditPage();
    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());

    // Go to page 2 first so the reset to page 1 is observable.
    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => expect(screen.getByText(/Page 2 of 3/i)).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/actor type/i), {
      target: { value: 'SYSTEM' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() => {
      const calls = listCallUrls(fetchMock);
      expect(calls.some((u) => u.includes('actorType=SYSTEM'))).toBe(true);
      expect(calls[calls.length - 1]).toContain('page=1');
      expect(calls[calls.length - 1]).toContain('actorType=SYSTEM');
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
    renderAuditPage();

    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );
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
    renderAuditPage();

    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole('button', { name: /view details for log 1/i }));

    await waitFor(() => expect(screen.getByText('Documents verified')).toBeTruthy());
    expect(screen.getByText('Previous account status')).toBeTruthy();
    expect(screen.getByText('New account status')).toBeTruthy();
    expect(screen.getByText('bidder42')).toBeTruthy();
    expect(screen.getByLabelText(/audit log details/i)).toBeTruthy();
  });

  it('shows an empty state when there are no logs', async () => {
    installFetch({ list: [] });
    renderAuditPage();

    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());
  });

  it('shows an error state with retry when the list request fails', async () => {
    installFetch({
      listResponder: () => jsonResponse(500, { error: 'Internal server error' }),
    });
    renderAuditPage();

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
    renderAuditPage();

    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole('button', { name: /view details for log 1/i }));

    await waitFor(() => expect(screen.getAllByText(/Audit log not found/i).length).toBeGreaterThan(0));
  });

  it('does not trigger requests while typing numeric filters; Apply sends the final draft', async () => {
    const fetchMock = installFetch({ list: [] });
    renderAuditPage();
    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());
    const initialCount = listCallUrls(fetchMock).length;

    const adminIdInput = screen.getByLabelText(/admin id/i);
    fireEvent.change(adminIdInput, { target: { value: '1' } });
    fireEvent.change(adminIdInput, { target: { value: '12' } });
    fireEvent.change(adminIdInput, { target: { value: '1234' } });
    expect(listCallUrls(fetchMock).length).toBe(initialCount);

    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));
    await waitFor(() => {
      const calls = listCallUrls(fetchMock);
      expect(calls.length).toBe(initialCount + 1);
      expect(calls[calls.length - 1]).toContain('adminId=1234');
    });
  });

  it('Reset Filters clears both draft and applied filters', async () => {
    const fetchMock = installFetch({ list: [] });
    renderAuditPage();
    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/admin id/i), { target: { value: '42' } });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));
    await waitFor(() =>
      expect(listCallUrls(fetchMock).some((u) => u.includes('adminId=42'))).toBe(true),
    );

    // An unapplied draft edit, then reset.
    fireEvent.change(screen.getByLabelText(/target user id/i), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: /reset filters/i }));

    expect(screen.getByLabelText(/admin id/i).value).toBe('');
    expect(screen.getByLabelText(/target user id/i).value).toBe('');
    await waitFor(() => {
      const calls = listCallUrls(fetchMock);
      const last = calls[calls.length - 1];
      expect(last).not.toContain('adminId=');
      expect(last).not.toContain('targetUserId=');
    });
  });

  it('prevents the API call when the date range is invalid', async () => {
    const fetchMock = installFetch({ list: [] });
    renderAuditPage();
    await waitFor(() => expect(screen.getByText(/No audit logs found/i)).toBeTruthy());
    const initialCount = listCallUrls(fetchMock).length;

    fireEvent.change(screen.getByLabelText(/^from$/i), {
      target: { value: '2026-02-01T10:00' },
    });
    fireEvent.change(screen.getByLabelText(/^to$/i), {
      target: { value: '2026-01-01T10:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() =>
      expect(screen.getByText(/From date must be earlier than or equal to To date/i)).toBeTruthy(),
    );
    expect(listCallUrls(fetchMock).length).toBe(initialCount);
  });

  it('ignores a stale list response that resolves after a newer one', async () => {
    const { pendingLists } = installDeferredFetch({ list: [USER_LOG] });
    renderAuditPage();
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );

    // Request A: next page with the still-applied (empty) filters.
    fireEvent.change(screen.getByLabelText(/actor type/i), {
      target: { value: 'SYSTEM' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => expect(pendingLists.length).toBe(1));

    // Request B: applying the draft supersedes A and resets to page 1.
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));
    await waitFor(() => expect(pendingLists.length).toBe(2));

    await act(async () => {
      pendingLists[1].resolve(
        jsonResponse(200, listBody([SESSION_LOG], { page: 1, totalItems: 1, totalPages: 1 })),
      );
    });
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'OPEN_SESSION' })).toBeTruthy(),
    );

    // A resolves late and must not overwrite B.
    await act(async () => {
      pendingLists[0].resolve(
        jsonResponse(
          200,
          listBody([USER_LOG], { page: 2, totalItems: 41, totalPages: 3, hasPrevPage: true }),
        ),
      );
    });
    expect(screen.getByRole('cell', { name: 'OPEN_SESSION' })).toBeTruthy();
    expect(screen.queryByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeNull();
    expect(screen.getByText(/Page 1/i)).toBeTruthy();
  });

  it('ignores a stale list error that arrives after a newer success', async () => {
    const { pendingLists } = installDeferredFetch({ list: [USER_LOG] });
    renderAuditPage();
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => expect(pendingLists.length).toBe(1));
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));
    await waitFor(() => expect(pendingLists.length).toBe(2));

    await act(async () => {
      pendingLists[1].resolve(
        jsonResponse(200, listBody([SESSION_LOG], { page: 1, totalItems: 1, totalPages: 1 })),
      );
    });
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'OPEN_SESSION' })).toBeTruthy(),
    );

    await act(async () => {
      pendingLists[0].reject(new Error('late failure'));
    });
    expect(screen.getByRole('cell', { name: 'OPEN_SESSION' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('invalidates outstanding list requests when unmounted', async () => {
    const { pendingLists } = installDeferredFetch({ list: [USER_LOG] });
    const { unmount, container } = renderAuditPage();
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => expect(pendingLists.length).toBe(1));

    unmount();
    await act(async () => {
      pendingLists[0].resolve(
        jsonResponse(200, listBody([SESSION_LOG], { page: 2, totalItems: 41, totalPages: 3 })),
      );
    });
    expect(container.textContent).toBe('');
  });

  it('keeps the newest detail selected when an older detail resolves late', async () => {
    const { pendingDetails } = installDeferredFetch({ list: [USER_LOG, SESSION_LOG] });
    renderAuditPage();
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /view details for log 1/i }));
    await waitFor(() => expect(pendingDetails.length).toBe(1));
    fireEvent.click(screen.getByRole('button', { name: /view details for log 2/i }));
    await waitFor(() => expect(pendingDetails.length).toBe(2));

    await act(async () => {
      pendingDetails[1].resolve(jsonResponse(200, { auditLog: SESSION_LOG }));
    });
    await waitFor(() => expect(screen.getByText('Session opened')).toBeTruthy());

    await act(async () => {
      pendingDetails[0].resolve(jsonResponse(200, { auditLog: USER_LOG }));
    });
    expect(screen.getByText('Session opened')).toBeTruthy();
    expect(screen.queryByText('Documents verified')).toBeNull();
  });

  it('does not reopen the drawer when a detail request resolves after closing', async () => {
    const { pendingDetails } = installDeferredFetch({ list: [USER_LOG] });
    renderAuditPage();
    await waitFor(() =>
      expect(screen.getByRole('cell', { name: 'APPROVE_BIDDER_VERIFICATION' })).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /view details for log 1/i }));
    await waitFor(() => expect(pendingDetails.length).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: /^close$/i }));
    await act(async () => {
      pendingDetails[0].resolve(jsonResponse(200, { auditLog: USER_LOG }));
    });

    expect(screen.queryByLabelText(/audit log details/i)).toBeNull();
    expect(screen.queryByText('Documents verified')).toBeNull();
  });
});
