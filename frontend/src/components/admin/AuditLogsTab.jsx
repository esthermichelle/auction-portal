import React, { useState } from "react";
import {
  AUDIT_ACTION_TYPES,
  AUDIT_ACTOR_TYPES,
  AUDIT_LOG_TYPES,
  fetchAuditLogById,
} from "../../api/admin.js";
import { formatDate } from "./adminFormat.js";
export function AuditLogsTab({
  logs = [],
  pagination,
  loading,
  error,
  onApplyFilters,
  onPageChange,
}) {
  const [draft, setDraft] = useState({
      logType: "",
      actorType: "",
      actionType: "",
      adminId: "",
      targetUserId: "",
      sessionId: "",
      from: "",
      to: "",
    }),
    [selected, setSelected] = useState(null),
    [err, setErr] = useState("");
  function apply(e) {
    e.preventDefault();
    const f = Object.fromEntries(Object.entries(draft).filter(([, v]) => v));
    if (f.from) f.from = new Date(f.from).toISOString();
    if (f.to) f.to = new Date(f.to).toISOString();
    if (f.from && f.to && Date.parse(f.from) > Date.parse(f.to)) {
      setErr('"From" timestamp must be earlier than or equal to "To".');
      return;
    }
    setErr("");
    onApplyFilters(f);
  }
  function field(name, label, options) {
    return (
      <label>
        {label}
        {options ? (
          <select
            value={draft[name]}
            onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
          >
            <option value="">All</option>
            {options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : (
          <input
            type={name === "from" || name === "to" ? "datetime-local" : "text"}
            value={draft[name]}
            onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
          />
        )}
      </label>
    );
  }
  return (
    <section aria-label="Audit logs">
      <form className="audit-filters" onSubmit={apply}>
        {field("logType", "Log type", AUDIT_LOG_TYPES)}
        {field("actorType", "Actor type", AUDIT_ACTOR_TYPES)}
        {field("actionType", "Action type", AUDIT_ACTION_TYPES)}
        {field("adminId", "Admin ID")}
        {field("targetUserId", "Target User ID")}
        {field("sessionId", "Session ID")}
        {field("from", "From")}
        {field("to", "To")}
        <div>
          <button className="btn btn--primary btn--sm">Apply filters</button>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={() => {
              setDraft({
                logType: "",
                actorType: "",
                actionType: "",
                adminId: "",
                targetUserId: "",
                sessionId: "",
                from: "",
                to: "",
              });
              onApplyFilters({});
            }}
          >
            Reset
          </button>
        </div>
      </form>
      {err && (
        <p className="alert alert--error" role="alert">
          {err}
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
                  {[
                    "Log ID",
                    "Type",
                    "Actor",
                    "Action",
                    "Target",
                    "Transition",
                    "Reason",
                    "Timestamp",
                    "",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.logId}>
                    <td>#{l.logId}</td>
                    <td>{l.logType}</td>
                    <td>
                      {l.actorType}
                      {l.adminId && ` (#${l.adminId})`}
                    </td>
                    <td>{l.actionType}</td>
                    <td>
                      {l.sessionId
                        ? `Session #${l.sessionId}`
                        : l.targetUserId
                          ? `User #${l.targetUserId}`
                          : "—"}
                    </td>
                    <td>
                      {l.previousStatus || l.newStatus
                        ? `${l.previousStatus || "—"} → ${l.newStatus || "—"}`
                        : "—"}
                    </td>
                    <td>{l.reason || "—"}</td>
                    <td>{formatDate(l.createdAt)}</td>
                    <td>
                      <button
                        className="btn btn--outline btn--sm"
                        onClick={async () =>
                          setSelected(await fetchAuditLogById(l.logId))
                        }
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pagination && (
            <div className="audit-pagination">
              <button
                disabled={pagination.page <= 1}
                onClick={() => onPageChange(pagination.page - 1)}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {pagination.totalPages ?? 1} (
                {pagination.totalItems ?? logs.length} entries)
              </span>
              <button
                disabled={pagination.hasNextPage === false}
                onClick={() => onPageChange(pagination.page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      {selected && (
        <div
          className="audit-drawer-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Audit log #${selected.logId}`}
        >
          <aside className="audit-drawer">
            <button onClick={() => setSelected(null)}>Close</button>
            <pre>{JSON.stringify(selected.raw ?? selected, null, 2)}</pre>
          </aside>
        </div>
      )}
    </section>
  );
}
