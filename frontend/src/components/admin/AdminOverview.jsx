import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminSessions } from '../../api/admin.js';
import { fetchAdminUsers } from '../../api/adminDirectory.js';
import { getErrorMessage } from '../../api/client.js';
import { ErrorBlock, PageHeading } from './adminGovernanceShared.jsx';

async function countSessionQueue(signal) {
  const first = await fetchAdminSessions({ page: 1, limit: 100, signal });
  if (!Array.isArray(first?.data) || !first.pagination)
    throw new Error('Unexpected session response.');
  let count = first.data.filter(
    (s) => s.sessionStatus === 'PENDING_APPROVAL',
  ).length;
  const pages = first.pagination.totalPages;
  // Session status is not a server-side filter yet. Avoid an unbounded scan.
  if (pages > 20) return { total: first.pagination.totalItems, pending: null };
  for (let page = 2; page <= pages; page++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const next = await fetchAdminSessions({ page, limit: 100, signal });
    if (!Array.isArray(next?.data))
      throw new Error('Unexpected session response.');
    count += next.data.filter(
      (s) => s.sessionStatus === 'PENDING_APPROVAL',
    ).length;
  }
  return { total: first.pagination.totalItems, pending: count };
}

export default function AdminOverview() {
  const [state, setState] = useState({});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.allSettled([
      fetchAdminUsers({
        page: 1,
        limit: 1,
        userRole: 'BIDDER',
        verificationStatus: 'PENDING',
        signal,
      }),
      countSessionQueue(signal),
    ])
      .then(([users, sessions]) => {
        if (signal.aborted) return;
        setState({
          users:
            users.status === 'fulfilled' &&
            Number.isFinite(users.value?.pagination?.totalItems)
              ? users.value.pagination.totalItems
              : null,
          sessions: sessions.status === 'fulfilled' ? sessions.value : null,
          error:
            users.status === 'rejected' || sessions.status === 'rejected'
              ? 'Some totals could not be loaded. Open a section to review its records.'
              : null,
          ready: true,
        });
      })
      .catch((err) => {
        if (!signal.aborted)
          setState({ ready: true, error: getErrorMessage(err) });
      });
    return () => controller.abort();
  }, [revision]);
  const stat = (name, value, to) => (
    <div className="ag-hub-stat">
      <span>{name}</span>
      <strong>{!state.ready ? '…' : (value ?? '—')}</strong>
      <Link to={to}>Review records</Link>
    </div>
  );
  return (
    <section className="ag-panel">
      <PageHeading
        title="Dashboard"
        description="Review outstanding requests and manage auction operations."
      >
        <button
          type="button"
          className="admin-secondary-button"
          disabled={!state.ready}
          onClick={() => {
            setState({});
            setRevision((n) => n + 1);
          }}
        >
          Refresh
        </button>
      </PageHeading>
      {!state.ready && <p role="status">Loading dashboard totals…</p>}
      {state.error && <ErrorBlock error={state.error} />}
      <div className="ag-hub-grid">
        {stat(
          'Pending bidder verifications',
          state.users,
          '/admin/users?queue=pending',
        )}
        {stat(
          'Sessions awaiting approval',
          state.sessions?.pending,
          '/admin/sessions',
        )}
        {stat(
          'Total auction sessions',
          state.sessions?.total,
          '/admin/sessions',
        )}
      </div>
      {state.sessions && state.sessions.pending === null && (
        <p className="admin-description">
          The session approval queue is too large to count in a single dashboard
          refresh. Open auction sessions to review it.
        </p>
      )}
      <h2>Administrative tasks</h2>
      <ul className="ag-worklist">
        <li>
          <Link to="/admin/sessions">Auction sessions</Link>
          <p>
            Review submissions, monitor bidding and settle eligible deposits.
          </p>
        </li>
        <li>
          <Link to="/admin/users">User management</Link>
          <p>Review bidders and manage administrator and seller accounts.</p>
        </li>
        <li>
          <Link to="/admin/reference-data">Reference data</Link>
          <p>Maintain storage sites and government bodies.</p>
        </li>
        <li>
          <Link to="/admin/audit-logs">Audit logs</Link>
          <p>Inspect recorded administrative and system actions.</p>
        </li>
      </ul>
    </section>
  );
}
