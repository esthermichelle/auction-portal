import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminManagedSessions } from '../api/adminSessions.js';
import { getErrorMessage } from '../api/client.js';
import { PaginationControls } from '../components/bidder/PaginationControls.jsx';
import '../styles/admin.css';

const PRIORITY_STATUSES = ['PENDING_APPROVAL', 'LIVE', 'SUSPENDED'];
const SESSION_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'SCHEDULED',
  'LIVE',
  'SUSPENDED',
  'CLOSED',
  'CANCELLED',
];

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export function AdminSessionsPage() {
  const [page, setPage] = useState(1);
  const [sessions, setSessions] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    fetchAdminManagedSessions({ page, limit: 20, signal: controller.signal })
      .then((result) => {
        if (!active) return;
        setSessions(result.data);
        setPagination(result.pagination);
      })
      .catch((caughtError) => {
        if (active && caughtError?.name !== 'AbortError') {
          setError(getErrorMessage(caughtError, 'Could not load auction sessions.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [page, refreshKey]);

  const visibleSessions = useMemo(() => (
    statusFilter
      ? sessions.filter((session) => session.status === statusFilter)
      : sessions
  ), [sessions, statusFilter]);

  function refresh() {
    setRefreshKey((current) => current + 1);
  }

  return (
    <section className="portal-page admin-sessions" aria-labelledby="admin-sessions-title">
      <header className="page-header">
        <div>
          <p className="eyebrow">Admin workspace</p>
          <h1 id="admin-sessions-title">Session Governance</h1>
        </div>
        <button type="button" className="btn btn--outline" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      <p className="admin-session-manual-note">
        Session transitions and overdue defaults are handled manually. Refresh to load the latest server state.
      </p>

      <div className="admin-session-priority" aria-label="Priority session status counts">
        {PRIORITY_STATUSES.map((status) => (
          <button
            type="button"
            className={`admin-session-pill${statusFilter === status ? ' is-selected' : ''}`}
            aria-pressed={statusFilter === status}
            key={status}
            onClick={() => setStatusFilter((current) => current === status ? '' : status)}
          >
            <span className={`admin-session-badge admin-session-badge--${status.toLowerCase()}`}>{status.replace('_', ' ')}</span>
            <span>{sessions.filter((session) => session.status === status).length} on this page</span>
          </button>
        ))}
      </div>

      <div className="admin-session-filter">
        <label className="admin-field" htmlFor="admin-session-status">Filter current page by status</label>
        <select id="admin-session-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="">All statuses on this page</option>
          {SESSION_STATUSES.map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
        </select>
      </div>

      {error ? <p className="alert alert--error" role="alert">{error}</p> : null}
      {loading ? <p role="status">Loading sessions…</p> : null}
      {!loading && !error && visibleSessions.length === 0 ? <p>No sessions match this page filter.</p> : null}

      {!error && visibleSessions.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Session</th><th>Status</th><th>Start</th><th>End</th><th>Listings</th><th>Action</th></tr>
            </thead>
            <tbody>
              {visibleSessions.map((session) => (
                <tr key={session.sessionId}>
                  <td>Session #{session.sessionId}</td>
                  <td><span className={`admin-session-badge admin-session-badge--${session.status.toLowerCase()}`}>{session.status.replace('_', ' ')}</span></td>
                  <td>{formatDate(session.startTime)}</td>
                  <td>{formatDate(session.endTime)}</td>
                  <td>{session.listingCount}</td>
                  <td><Link to={`/admin/sessions/${encodeURIComponent(session.sessionId)}`}>Manage session</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <PaginationControls pagination={pagination} onPageChange={setPage} label="Sessions" />
    </section>
  );
}
