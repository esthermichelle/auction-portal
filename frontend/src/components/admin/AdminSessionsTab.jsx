import React, { useEffect, useRef, useState } from 'react';
import { fetchAdminSessions, fetchAdminSession } from '../../api/admin.js';
import AdminSessionDetails from './AdminSessionDetails.jsx';
import { dateText, label, typeText } from './sessionDisplay.js';
import './adminSessions.css';

export default function AdminSessionsTab({ routeSessionId, onNavigate } = {}) {
  const [page, setPage] = useState(1);
  const [localId, selectLocal] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const id = routeSessionId === undefined ? localId : routeSessionId;
  function select(value) {
    if (onNavigate) onNavigate(value);
    else selectLocal(value);
  }
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const [state, setState] = useState({});
  const heading = useRef(null);
  const previous = useRef(null);
  const key = JSON.stringify([id, page, revision]);
  const { result, error } = state.key === key ? state : {};
  const loading = !result && !error;
  function refresh() {
    setRevision((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const value =
          id === null
            ? await fetchAdminSessions({ page, limit: 20, signal })
            : await fetchAdminSession(id, { signal });
        if (
          id === null
            ? !Array.isArray(value?.data)
            : String(value?.sessionId) !== String(id)
        )
          throw new Error('Unexpected session response.');
        if (!signal.aborted) setState({ key, result: value });
      } catch (e) {
        if (!signal.aborted)
          setState({
            key,
            error: e.message || 'Unable to load auction sessions.',
          });
      }
    }
    load();
    return () => controller.abort();
  }, [key, id, page]);
  useEffect(() => {
    if (id !== null) heading.current?.focus();
    else if (previous.current !== null && !loading) {
      const target = Array.from(
        heading.current.closest('section').querySelectorAll('[data-session]'),
      ).find((el) => el.dataset.session === String(previous.current));
      (target ?? heading.current).focus();
      previous.current = null;
    }
  }, [id, loading]);
  const pagination = result?.pagination ?? result?.meta;
  const rows =
    id === null && result?.data
      ? result.data.filter(
          (s) => !statusFilter || s.sessionStatus === statusFilter,
        )
      : [];
  return (
    <section className="admin-sessions">
      {id !== null && (
        <button
          type="button"
          className="admin-secondary-button"
          onClick={() => {
            previous.current = id;
            select(null);
            setNotice('');
            refresh();
          }}
        >
          ← Back to sessions
        </button>
      )}
      <div className="admin-page-heading">
        <div>
          <p className="admin-breadcrumb">Administration / Auction sessions</p>
          <h1 tabIndex={-1} ref={heading}>
            {id === null ? 'Auction sessions' : 'Session #' + id}
          </h1>
          <p className="admin-description">
            {id === null ? 'Review submissions and manage auctions. ' : ''}All
            times shown in Cairo time.
          </p>
        </div>
        <button
          type="button"
          className="admin-secondary-button"
          disabled={loading}
          onClick={() => {
            setNotice('');
            refresh();
          }}
        >
          Refresh
        </button>
      </div>
      {notice && (
        <p role="status" className="as-notice">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">Loading auction sessions…</p>
      ) : error ? (
        <div className="admin-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={refresh}>
            Try again
          </button>
        </div>
      ) : id !== null ? (
        <AdminSessionDetails
          session={result}
          onComplete={(message) => {
            setNotice(message);
            refresh();
          }}
        />
      ) : (
        <>
          <div className="ag-filters">
            <label className="ag-field">
              Status on this page
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                {[
                  'PENDING_APPROVAL',
                  'LIVE',
                  'SUSPENDED',
                  'SCHEDULED',
                  'DRAFT',
                  'CLOSED',
                  'CANCELLED',
                ].map((value) => (
                  <option key={value} value={value}>
                    {label(value)}
                  </option>
                ))}
              </select>
            </label>
            {statusFilter && (
              <p className="admin-description">
                {rows.length} matching on this page. Use pagination to review
                other pages.
              </p>
            )}
          </div>
          {!rows.length ? (
            <div className="admin-empty">
              <h2>No auction sessions</h2>
              <p>
                {statusFilter
                  ? 'No sessions match this status on the current page.'
                  : 'No sessions were found on this page.'}
              </p>
            </div>
          ) : (
            <div
              className="admin-table-container"
              tabIndex={0}
              role="region"
              aria-label="Auction sessions"
            >
              <table className="admin-table">
                <thead>
                  <tr>
                    {[
                      'Session',
                      'Status',
                      'Start time',
                      'End time',
                      'Listings',
                      'Review',
                    ].map((t) => (
                      <th key={t} scope="col">
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.sessionId}>
                      <td>
                        <strong>#{s.sessionId}</strong>
                        <span className="admin-cell-secondary">
                          {typeText(s.sessionType)}
                        </span>
                      </td>
                      <td>
                        <span
                          className="admin-status"
                          data-status={s.sessionStatus}
                        >
                          {label(s.sessionStatus)}
                        </span>
                      </td>
                      <td>{dateText(s.startTime)}</td>
                      <td>{dateText(s.endTime)}</td>
                      <td>{s.listings?.length ?? '—'}</td>
                      <td>
                        <button
                          className="admin-secondary-button"
                          type="button"
                          data-session={s.sessionId}
                          aria-label={
                            'View details for session #' + s.sessionId
                          }
                          onClick={() => select(s.sessionId)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pagination && (
            <nav className="admin-pagination" aria-label="Session pages">
              <span>{pagination.totalItems} sessions</span>
              <div className="admin-pagination-controls">
                <button
                  type="button"
                  className="admin-secondary-button"
                  disabled={!pagination.hasPrevPage}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {page} of {Math.max(1, pagination.totalPages)}
                </span>
                <button
                  type="button"
                  className="admin-secondary-button"
                  disabled={!pagination.hasNextPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
