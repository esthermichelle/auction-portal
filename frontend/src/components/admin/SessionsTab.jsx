import React, { useState } from 'react';
import { formatDate, formatMoney } from './adminFormat.js';

const SESSION_ACTIONS = {
  APPROVE_SESSION: { label: 'Approve', className: 'btn--primary' },
  RETURN_SESSION: { label: 'Return to draft', className: 'btn--outline' },
  SUSPEND_SESSION: { label: 'Suspend', className: 'btn--outline' },
  EXTEND_SESSION: { label: 'Extend', className: 'btn--outline' },
  RESUME_SESSION: { label: 'Resume', className: 'btn--primary' },
  CLOSE_SESSION: { label: 'Close session', className: 'btn--danger' },
  CANCEL_SESSION: { label: 'Cancel', className: 'btn--outline' },
};

function getSessionActions(status) {
  if (status === 'PENDING_APPROVAL')
    return ['APPROVE_SESSION', 'RETURN_SESSION'];
  if (status === 'SCHEDULED') return ['CANCEL_SESSION'];
  if (status === 'LIVE') {
    return [
      'SUSPEND_SESSION',
      'EXTEND_SESSION',
      'CLOSE_SESSION',
      'CANCEL_SESSION',
    ];
  }
  if (status === 'SUSPENDED') {
    return ['RESUME_SESSION', 'CLOSE_SESSION', 'CANCEL_SESSION'];
  }
  return [];
}

function getStatusClass(status) {
  if (status === 'LIVE') return 'badge badge--open';
  if (
    status === 'PENDING_APPROVAL' ||
    status === 'SCHEDULED' ||
    status === 'SUSPENDED'
  ) {
    return 'badge badge--warning';
  }
  if (status === 'CLOSED' || status === 'CANCELLED')
    return 'badge badge--closed';
  return 'badge badge--neutral';
}

export function SessionsTab({
  sessions = [],
  loading,
  error,
  onActionRequest,
  allowManualClose = false,
}) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  if (loading)
    return <div className="empty-card">Loading auction sessions…</div>;
  if (error)
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );

  const filteredSessions = sessions.filter(
    (session) =>
      (statusFilter === 'ALL' || session.status === statusFilter) &&
      `${session.sessionId} ${session.title} ${session.sellerName || ''} ${session.sessionType || ''}`
        .toLowerCase()
        .includes(searchText.toLowerCase()),
  );

  return (
    <section aria-label="Manage auction sessions">
      <div className="filter-bar">
        <input
          className="filter-input"
          aria-label="Search sessions"
          placeholder="Search by ID, title or seller"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
        />
        <select
          className="filter-select"
          aria-label="Filter sessions by status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          {[
            'ALL',
            'PENDING_APPROVAL',
            'SCHEDULED',
            'LIVE',
            'SUSPENDED',
            'CLOSED',
            'CANCELLED',
            'DRAFT',
          ].map((sessionStatus) => (
            <option key={sessionStatus} value={sessionStatus}>
              {sessionStatus === 'ALL' ? 'All statuses' : sessionStatus}
            </option>
          ))}
        </select>
      </div>
      {!filteredSessions.length ? (
        <div className="empty-card">No sessions match the current filters.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Session</th>
                <th>Seller</th>
                <th>Type</th>
                <th>Status</th>
                <th>Ends</th>
                <th>Deposit</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredSessions.map((session) => (
                <tr key={session.sessionId}>
                  <td>
                    <strong>#{session.sessionId}</strong> — {session.title}
                  </td>
                  <td>{session.sellerName || session.sellerId || '—'}</td>
                  <td>{session.sessionType || '—'}</td>
                  <td>
                    <span className={getStatusClass(session.status)}>
                      {session.status}
                    </span>
                  </td>
                  <td>{formatDate(session.endTime)}</td>
                  <td>{formatMoney(session.depositAmount)}</td>
                  <td>
                    <div className="admin-actions-cell">
                      {getSessionActions(session.status).filter((actionName) => allowManualClose || actionName !== 'CLOSE_SESSION').map((actionName) => {
                        const action = SESSION_ACTIONS[actionName];
                        return (
                          <button
                            key={actionName}
                            type="button"
                            className={`btn ${action.className} btn--sm`}
                            onClick={() => onActionRequest(actionName, session)}
                          >
                            {action.label}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
