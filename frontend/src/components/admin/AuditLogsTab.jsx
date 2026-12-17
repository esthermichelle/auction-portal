import React, { useEffect, useState } from 'react';
import {
  AUDIT_ACTION_TYPES,
  AUDIT_ACTOR_TYPES,
  AUDIT_LOG_TYPES,
  fetchAuditLogById,
} from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { formatDate } from './adminFormat.js';

const INITIAL_FILTERS = {
  logType: '',
  actorType: '',
  actionType: '',
  adminId: '',
  targetUserId: '',
  sessionId: '',
  from: '',
  to: '',
};

const TABLE_HEADERS = [
  'Log ID',
  'Type',
  'Actor',
  'Action',
  'Target',
  'Transition',
  'Reason',
  'Timestamp',
  '',
];

export function AuditLogsTab({
  logs = [],
  pagination,
  loading,
  error,
  onApplyFilters,
  onPageChange,
}) {
  const [draftFilters, setDraftFilters] = useState(INITIAL_FILTERS);
  const [selectedLog, setSelectedLog] = useState(null);
  const [inspectingId, setInspectingId] = useState(null);
  const [filterError, setFilterError] = useState('');
  const [inspectError, setInspectError] = useState('');

  useEffect(() => {
    if (!selectedLog) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') setSelectedLog(null);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedLog]);

  function handleFilterSubmit(event) {
    event.preventDefault();
    const nextFilters = Object.fromEntries(
      Object.entries(draftFilters)
        .map(([key, value]) => [
          key,
          typeof value === 'string' ? value.trim() : value,
        ])
        .filter(([, value]) => Boolean(value)),
    );
    for (const fieldName of ['from', 'to']) {
      if (!nextFilters[fieldName]) continue;
      const parsedDate = new Date(nextFilters[fieldName]);
      if (Number.isNaN(parsedDate.getTime())) {
        setFilterError(
          `Enter a valid "${fieldName === 'from' ? 'From' : 'To'}" timestamp.`,
        );
        return;
      }
      nextFilters[fieldName] = parsedDate.toISOString();
    }
    if (
      nextFilters.from &&
      nextFilters.to &&
      Date.parse(nextFilters.from) > Date.parse(nextFilters.to)
    ) {
      setFilterError('"From" timestamp must be earlier than or equal to "To".');
      return;
    }
    setFilterError('');
    onApplyFilters(nextFilters);
  }

  function handleResetFilters() {
    setDraftFilters(INITIAL_FILTERS);
    setFilterError('');
    onApplyFilters({});
  }

  async function handleInspectLog(logId) {
    setInspectingId(logId);
    setInspectError('');
    try {
      setSelectedLog(await fetchAuditLogById(logId));
    } catch (caughtError) {
      setInspectError(
        getErrorMessage(caughtError, `Could not load audit log #${logId}.`),
      );
    } finally {
      setInspectingId(null);
    }
  }

  function renderFilterField(name, label, options) {
    const inputType =
      name === 'from' || name === 'to' ? 'datetime-local' : 'text';
    return (
      <label key={name}>
        {label}
        {options ? (
          <select
            value={draftFilters[name]}
            onChange={(event) =>
              setDraftFilters((previous) => ({
                ...previous,
                [name]: event.target.value,
              }))
            }
          >
            <option value="">All</option>
            {options.map((optionValue) => (
              <option key={optionValue} value={optionValue}>
                {optionValue}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={inputType}
            value={draftFilters[name]}
            onChange={(event) =>
              setDraftFilters((previous) => ({
                ...previous,
                [name]: event.target.value,
              }))
            }
          />
        )}
      </label>
    );
  }

  const totalPages = pagination?.totalPages ?? 1;
  const isFirstPage = !pagination || pagination.page <= 1;
  const isLastPage =
    !pagination ||
    pagination.hasNextPage === false ||
    pagination.page >= totalPages;

  return (
    <section aria-label="Audit logs">
      <form className="audit-filters" onSubmit={handleFilterSubmit}>
        {renderFilterField('logType', 'Log type', AUDIT_LOG_TYPES)}
        {renderFilterField('actorType', 'Actor type', AUDIT_ACTOR_TYPES)}
        {renderFilterField('actionType', 'Action type', AUDIT_ACTION_TYPES)}
        {renderFilterField('adminId', 'Admin ID')}
        {renderFilterField('targetUserId', 'Target User ID')}
        {renderFilterField('sessionId', 'Session ID')}
        {renderFilterField('from', 'From')}
        {renderFilterField('to', 'To')}
        <div className="admin-actions-cell">
          <button type="submit" className="btn btn--primary btn--sm">
            Apply filters
          </button>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={handleResetFilters}
          >
            Reset
          </button>
        </div>
      </form>
      {filterError && (
        <p className="alert alert--error" role="alert">
          {filterError}
        </p>
      )}
      {inspectError && (
        <p className="alert alert--error" role="alert">
          {inspectError}
        </p>
      )}
      {loading ? (
        <div className="empty-card">Loading audit logs…</div>
      ) : error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : !logs.length ? (
        <div className="empty-state">
          No audit log entries match the current filters.
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="audit-table">
              <thead>
                <tr>
                  {TABLE_HEADERS.map((heading, index) => (
                    <th key={heading || `actions-${index}`}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => {
                  const targetLabel = entry.sessionId
                    ? `Session #${entry.sessionId}`
                    : entry.targetUserId
                      ? `User #${entry.targetUserId}`
                      : '—';
                  const transitionLabel =
                    entry.previousStatus || entry.newStatus
                      ? `${entry.previousStatus || '—'} → ${entry.newStatus || '—'}`
                      : '—';
                  return (
                    <tr key={entry.logId}>
                      <td>#{entry.logId}</td>
                      <td>{entry.logType}</td>
                      <td>
                        {entry.actorType}{' '}
                        {entry.adminId && ` (#${entry.adminId})`}
                      </td>
                      <td>{entry.actionType}</td>
                      <td>{targetLabel}</td>
                      <td>{transitionLabel}</td>
                      <td>{entry.reason || '—'}</td>
                      <td>{formatDate(entry.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn--outline btn--sm"
                          disabled={inspectingId === entry.logId}
                          onClick={() => handleInspectLog(entry.logId)}
                        >
                          {inspectingId === entry.logId
                            ? 'Loading…'
                            : 'Inspect'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pagination && (
            <div className="audit-pagination">
              <button
                type="button"
                className="btn btn--outline btn--sm"
                disabled={isFirstPage}
                onClick={() => onPageChange(pagination.page - 1)}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {totalPages} (
                {pagination.totalItems ?? logs.length} entries)
              </span>
              <button
                type="button"
                className="btn btn--outline btn--sm"
                disabled={isLastPage}
                onClick={() => onPageChange(pagination.page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      {selectedLog && (
        <div
          className="audit-drawer-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Audit log #${selectedLog.logId}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedLog(null);
          }}
        >
          <aside className="audit-drawer">
            <div className="admin-toolbar">
              <h3 className="admin-section-title">
                Audit Log #{selectedLog.logId}
              </h3>
              <button
                type="button"
                className="btn btn--outline btn--sm"
                onClick={() => setSelectedLog(null)}
              >
                Close
              </button>
            </div>
            <pre className="admin-json-preview">
              {JSON.stringify(selectedLog.raw ?? selectedLog, null, 2)}
            </pre>
          </aside>
        </div>
      )}
    </section>
  );
}
