import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AUDIT_ACTOR_TYPE_VALUES,
  AUDIT_LOG_TYPE_VALUES,
  SESSION_AUDIT_ACTION_VALUES,
  USER_AUDIT_ACTION_VALUES,
  fetchAuditLogById,
  fetchAuditLogs,
} from '../api/audit.js';
import { getErrorMessage } from '../api/client.js';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { LoadingState } from '../components/LoadingState.jsx';

const EMPTY_FILTERS = {
  logType: '',
  actorType: '',
  actionType: '',
  adminId: '',
  targetUserId: '',
  sessionId: '',
  from: '',
  to: '',
};

export function formatTimestamp(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDateValue(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function actorLabel(log) {
  if (!log) return '—';
  if (log.actorType === 'SYSTEM') return 'System';
  const admin = log.actorAdmin;
  if (admin) {
    return admin.email || admin.username || (log.adminId ? `Admin ${log.adminId}` : 'Admin');
  }
  return log.adminId ? `Admin ${log.adminId}` : log.actorType ?? '—';
}

function targetLabel(log) {
  if (log?.userLog) {
    const target = log.userLog.targetUser;
    const id = log.userLog.targetUserId ?? target?.userId;
    if (target?.email) return target.email;
    if (target?.username) return target.username;
    return id ? `User ${id}` : 'User';
  }
  if (log?.sessionLog) {
    const session = log.sessionLog.session;
    const id = log.sessionLog.sessionId ?? session?.sessionId;
    return id ? `Session ${id}` : 'Session';
  }
  return '—';
}

function targetLink(log) {
  const label = targetLabel(log);
  if (log?.sessionLog) {
    const sessionId = log.sessionLog.sessionId ?? log.sessionLog.session?.sessionId;
    return sessionId ? <Link to={`/admin/sessions/${encodeURIComponent(sessionId)}`}>{label}</Link> : label;
  }
  return log?.userLog ? <Link to="/admin/users">{label}</Link> : label;
}

function detailErrorMessage(err) {
  if (err?.status === 401) return 'Your session has expired. Please log in again.';
  if (err?.status === 403) return 'You do not have permission to view audit logs.';
  if (err?.status === 404) return 'Audit log not found.';
  if (err?.status === 400) return getErrorMessage(err, 'Invalid audit log ID.');
  return getErrorMessage(err, 'Could not load audit log details.');
}

function DetailRow({ label, children }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div className="detail-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function AuditLogDetails({ log, onClose, closeButtonRef }) {
  const actor = log.actorAdmin;
  const userLog = log.userLog;
  const sessionLog = log.sessionLog;

  return (
    <aside
      className="audit-drawer"
      role="dialog"
      aria-modal="false"
      aria-label="Audit log details"
    >
      <div className="audit-drawer-header">
        <h2>Audit log details</h2>
        <button type="button" ref={closeButtonRef} onClick={onClose}>
          Close
        </button>
      </div>

      <dl className="audit-details">
        <DetailRow label="Log ID">{String(log.logId ?? '—')}</DetailRow>
        <DetailRow label="Timestamp">{formatTimestamp(log.actionTimestamp)}</DetailRow>
        <DetailRow label="Category">{log.logType ?? '—'}</DetailRow>
        <DetailRow label="Actor type">{log.actorType ?? '—'}</DetailRow>
        <DetailRow label="Action">{log.actionType ?? '—'}</DetailRow>
        <DetailRow label="Description">{log.actionDescription || '—'}</DetailRow>
        <DetailRow label="Admin ID">
          {log.adminId !== null && log.adminId !== undefined ? String(log.adminId) : '—'}
        </DetailRow>
      </dl>

      {actor ? (
        <>
          <h3>Actor</h3>
          <dl className="audit-details">
            <DetailRow label="Actor email">{actor.email || '—'}</DetailRow>
            <DetailRow label="Actor username">{actor.username || '—'}</DetailRow>
            <DetailRow label="Actor name">
              {[actor.fname, actor.minit, actor.lname].filter(Boolean).join(' ') || '—'}
            </DetailRow>
            <DetailRow label="Department">{actor.department || '—'}</DetailRow>
          </dl>
        </>
      ) : (
        <>
          <h3>Actor</h3>
          <p>{log.actorType === 'SYSTEM' ? 'System' : '—'}</p>
        </>
      )}

      {userLog ? (
        <>
          <h3>Target user</h3>
          <dl className="audit-details">
            <DetailRow label="Target user ID">
              {String(userLog.targetUserId ?? userLog.targetUser?.userId ?? '—')}
            </DetailRow>
            <DetailRow label="Target email">{userLog.targetUser?.email || '—'}</DetailRow>
            <DetailRow label="Target username">{userLog.targetUser?.username || '—'}</DetailRow>
            <DetailRow label="Target role">{userLog.targetUser?.userRole || '—'}</DetailRow>
            <DetailRow label="Target account status">
              {userLog.targetUser?.accountStatus || '—'}
            </DetailRow>
            <DetailRow label="Previous account status">
              {userLog.previousAccountStatus || '—'}
            </DetailRow>
            <DetailRow label="New account status">{userLog.newAccountStatus || '—'}</DetailRow>
          </dl>
        </>
      ) : null}

      {sessionLog ? (
        <>
          <h3>Session</h3>
          <dl className="audit-details">
            <DetailRow label="Session ID">
              {String(sessionLog.sessionId ?? sessionLog.session?.sessionId ?? '—')}
            </DetailRow>
            <DetailRow label="Session type">{sessionLog.session?.sessionType || '—'}</DetailRow>
            <DetailRow label="Session status">{sessionLog.session?.sessionStatus || '—'}</DetailRow>
            <DetailRow label="Seller ID">
              {sessionLog.session?.sellerId !== null &&
              sessionLog.session?.sellerId !== undefined
                ? String(sessionLog.session.sellerId)
                : '—'}
            </DetailRow>
            <DetailRow label="Start time">{formatDateValue(sessionLog.session?.startTime)}</DetailRow>
            <DetailRow label="End time">{formatDateValue(sessionLog.session?.endTime)}</DetailRow>
            <DetailRow label="Previous session status">
              {sessionLog.previousSessionStatus || '—'}
            </DetailRow>
            <DetailRow label="New session status">{sessionLog.newSessionStatus || '—'}</DetailRow>
          </dl>
        </>
      ) : null}
    </aside>
  );
}

function getListErrorMessage(err) {
  if (err?.status === 401) {
    return 'Your session has expired. Please log in again.';
  }
  if (err?.status === 403) {
    return 'You do not have permission to view audit logs.';
  }
  return getErrorMessage(err, 'Could not load audit logs.');
}

export function AuditLogsPage() {
  // Inputs edit the draft only; requests run against the applied filters.
  const [draftFilters, setDraftFilters] = useState(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalItems: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [selectedLog, setSelectedLog] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  // Monotonic request IDs: only the newest request may update state, so a
  // slow earlier response can never overwrite a newer one.
  const listRequestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);
  const drawerCloseRef = useRef(null);
  const previouslyFocusedRef = useRef(null);

  const loadLogs = useCallback(async () => {
    const requestId = ++listRequestIdRef.current;

    // Client-side guard mirroring the backend from<=to rule.
    if (
      appliedFilters.from &&
      appliedFilters.to &&
      Date.parse(appliedFilters.from) > Date.parse(appliedFilters.to)
    ) {
      setError('From date must be earlier than or equal to To date.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const result = await fetchAuditLogs({ ...appliedFilters, page, limit });
      if (requestId !== listRequestIdRef.current) return;
      setData(result.data);
      setPagination(result.pagination);
    } catch (err) {
      if (requestId !== listRequestIdRef.current) return;
      setError(getListErrorMessage(err));
    } finally {
      if (requestId === listRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [appliedFilters, page, limit]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs, reloadKey]);

  // Invalidate any outstanding requests when unmounting.
  useEffect(
    () => () => {
      listRequestIdRef.current += 1;
      detailRequestIdRef.current += 1;
    },
    [],
  );

  // Focus management for the detail drawer.
  useEffect(() => {
    if (selectedLog || detailLoading || detailError) {
      drawerCloseRef.current?.focus?.();
    }
  }, [selectedLog, detailLoading, detailError]);

  const closeDetails = useCallback(() => {
    // Invalidate any pending detail request so it cannot reopen the drawer.
    detailRequestIdRef.current += 1;
    setSelectedLog(null);
    setDetailError('');
    setDetailLoading(false);
    previouslyFocusedRef.current?.focus?.();
  }, []);

  useEffect(() => {
    if (!selectedLog && !detailLoading && !detailError) return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape') closeDetails();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selectedLog, detailLoading, detailError, closeDetails]);

  function updateFilter(name, value) {
    setDraftFilters((prev) => ({ ...prev, [name]: value }));
  }

  function applyFilters(event) {
    event.preventDefault();
    setAppliedFilters({ ...draftFilters });
    setPage(1);
  }

  function resetFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters({ ...EMPTY_FILTERS });
    setPage(1);
  }

  async function handleInspect(log, event) {
    const requestId = ++detailRequestIdRef.current;
    previouslyFocusedRef.current =
      event?.currentTarget ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setSelectedLog(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const auditLog = await fetchAuditLogById(log.logId);
      if (requestId !== detailRequestIdRef.current) return;
      setSelectedLog(auditLog);
    } catch (err) {
      if (requestId !== detailRequestIdRef.current) return;
      setDetailError(detailErrorMessage(err));
    } finally {
      if (requestId === detailRequestIdRef.current) {
        setDetailLoading(false);
      }
    }
  }

  const totalPages = pagination.totalPages ?? 0;
  const hasNextPage = Boolean(pagination.hasNextPage);
  const hasPrevPage = Boolean(pagination.hasPrevPage);
  const showDrawer = Boolean(selectedLog || detailLoading || detailError);

  return (
    <section className="audit-page">
      <h1>Audit Logs</h1>
      <p className="audit-intro">
        Administrative and system actions recorded by the portal. Use the
        filters to narrow the list; results are loaded from the server.
      </p>

      <form className="audit-filters" onSubmit={applyFilters}>
        <label>
          Log type
          <select
            name="logType"
            value={draftFilters.logType}
            onChange={(e) => updateFilter('logType', e.target.value)}
          >
            <option value="">All</option>
            {AUDIT_LOG_TYPE_VALUES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label>
          Actor type
          <select
            name="actorType"
            value={draftFilters.actorType}
            onChange={(e) => updateFilter('actorType', e.target.value)}
          >
            <option value="">All</option>
            {AUDIT_ACTOR_TYPE_VALUES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label>
          Action type
          <select
            name="actionType"
            value={draftFilters.actionType}
            onChange={(e) => updateFilter('actionType', e.target.value)}
          >
            <option value="">All</option>
            <optgroup label="User actions">
              {USER_AUDIT_ACTION_VALUES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </optgroup>
            <optgroup label="Session actions">
              {SESSION_AUDIT_ACTION_VALUES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </optgroup>
          </select>
        </label>

        <label>
          Admin ID
          <input
            type="text"
            inputMode="numeric"
            name="adminId"
            value={draftFilters.adminId}
            onChange={(e) => updateFilter('adminId', e.target.value)}
          />
        </label>

        <label>
          Target user ID
          <input
            type="text"
            inputMode="numeric"
            name="targetUserId"
            value={draftFilters.targetUserId}
            onChange={(e) => updateFilter('targetUserId', e.target.value)}
          />
        </label>

        <label>
          Session ID
          <input
            type="text"
            inputMode="numeric"
            name="sessionId"
            value={draftFilters.sessionId}
            onChange={(e) => updateFilter('sessionId', e.target.value)}
          />
        </label>

        <label>
          From
          <input
            type="datetime-local"
            name="from"
            value={draftFilters.from}
            onChange={(e) => updateFilter('from', e.target.value)}
          />
        </label>

        <label>
          To
          <input
            type="datetime-local"
            name="to"
            value={draftFilters.to}
            onChange={(e) => updateFilter('to', e.target.value)}
          />
        </label>

        <label>
          Items per page
          <select
            name="limit"
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>

        <div className="audit-filter-actions">
          <button type="submit">Apply filters</button>
          <button type="button" className="secondary" onClick={resetFilters}>
            Reset filters
          </button>
        </div>
      </form>

      <ErrorMessage message={error} />
      {error ? (
        <button
          type="button"
          className="secondary"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          Retry
        </button>
      ) : null}

      {loading && data.length === 0 ? (
        <LoadingState label="Loading audit logs…" />
      ) : null}
      {loading && data.length > 0 ? (
        <p role="status" className="loading-state">
          Loading…
        </p>
      ) : null}

      {!loading && !error && data.length === 0 ? (
        <p className="empty-state" role="status">
          No audit logs found. Try adjusting the filters.
        </p>
      ) : null}

      {data.length > 0 ? (
        <div className="table-scroll">
          <table className="audit-table">
            <thead>
              <tr>
                <th scope="col">Log ID</th>
                <th scope="col">Timestamp</th>
                <th scope="col">Actor</th>
                <th scope="col">Category</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {data.map((log) => (
                <tr key={String(log.logId)}>
                  <td>{String(log.logId)}</td>
                  <td>{formatTimestamp(log.actionTimestamp)}</td>
                  <td>{actorLabel(log)}</td>
                  <td>{log.logType ?? '—'}</td>
                  <td>{log.actionType ?? '—'}</td>
                  <td>{targetLink(log)}</td>
                  <td>
                    <button
                      type="button"
                      className="secondary inspect-button"
                      aria-label={`View details for log ${log.logId}`}
                      onClick={(event) => handleInspect(log, event)}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="audit-pagination">
        <button
          type="button"
          className="secondary"
          disabled={!hasPrevPage || loading}
          onClick={() => setPage((prev) => Math.max(1, prev - 1))}
        >
          Previous
        </button>
        <span aria-live="polite">
          Page {pagination.page ?? page}
          {totalPages ? ` of ${totalPages}` : ''}
          {' · '}
          {pagination.totalItems ?? 0} total
        </span>
        <button
          type="button"
          className="secondary"
          disabled={!hasNextPage || loading}
          onClick={() => setPage((prev) => prev + 1)}
        >
          Next
        </button>
      </div>

      {showDrawer ? (
        <div className="audit-drawer-overlay" role="presentation">
          {detailLoading ? (
            <aside className="audit-drawer" role="dialog" aria-modal="false" aria-label="Audit log details">
              <div className="audit-drawer-header">
                <h2>Audit log details</h2>
                <button type="button" ref={drawerCloseRef} onClick={closeDetails}>
                  Close
                </button>
              </div>
              <LoadingState label="Loading audit log details…" />
            </aside>
          ) : detailError ? (
            <aside className="audit-drawer" role="dialog" aria-modal="false" aria-label="Audit log details">
              <div className="audit-drawer-header">
                <h2>Audit log details</h2>
                <button type="button" ref={drawerCloseRef} onClick={closeDetails}>
                  Close
                </button>
              </div>
              <ErrorMessage message={detailError} />
            </aside>
          ) : selectedLog ? (
            <AuditLogDetails
              log={selectedLog}
              onClose={closeDetails}
              closeButtonRef={drawerCloseRef}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
