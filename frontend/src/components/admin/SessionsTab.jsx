import React, { useState } from "react";
import { formatDate, formatMoney } from "./adminFormat.js";
export function SessionsTab({
  sessions = [],
  loading,
  error,
  onActionRequest,
}) {
  const [status, setStatus] = useState("ALL"),
    [search, setSearch] = useState("");
  if (loading)
    return <div className="empty-card">Loading auction sessions…</div>;
  if (error)
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );
  const rows = sessions.filter(
    (s) =>
      (status === "ALL" || s.status === status) &&
      `${s.sessionId} ${s.title} ${s.sellerName || ""} ${s.sessionType || ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <section aria-label="Manage auction sessions">
      <div className="filter-bar">
        <input
          className="filter-input"
          aria-label="Search sessions"
          placeholder="Search by ID, title or seller"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="filter-select"
          aria-label="Filter sessions by status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {[
            "ALL",
            "PENDING_APPROVAL",
            "SCHEDULED",
            "LIVE",
            "SUSPENDED",
            "CLOSED",
            "CANCELLED",
            "DRAFT",
          ].map((x) => (
            <option key={x} value={x}>
              {x === "ALL" ? "All statuses" : x}
            </option>
          ))}
        </select>
      </div>
      {!rows.length ? (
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
              {rows.map((s) => (
                <tr key={s.sessionId}>
                  <td>
                    <strong>#{s.sessionId}</strong> — {s.title}
                  </td>
                  <td>{s.sellerName || s.sellerId || "—"}</td>
                  <td>{s.sessionType || "—"}</td>
                  <td>{s.status}</td>
                  <td>{formatDate(s.endTime)}</td>
                  <td>{formatMoney(s.depositAmount)}</td>
                  <td>
                    <div className="admin-actions-cell">
                      {(s.status === "PENDING_APPROVAL"
                        ? ["APPROVE_SESSION", "RETURN_SESSION"]
                        : s.status === "LIVE"
                          ? [
                              "SUSPEND_SESSION",
                              "EXTEND_SESSION",
                              "CLOSE_SESSION",
                              "CANCEL_SESSION",
                            ]
                          : s.status === "SUSPENDED"
                            ? [
                                "RESUME_SESSION",
                                "CLOSE_SESSION",
                                "CANCEL_SESSION",
                              ]
                            : []
                      ).map((a) => (
                        <button
                          key={a}
                          className="btn btn--outline btn--sm"
                          onClick={() => onActionRequest(a, s)}
                        >
                          {
                            {
                              APPROVE_SESSION: "Approve",
                              RETURN_SESSION: "Return to draft",
                              SUSPEND_SESSION: "Suspend",
                              EXTEND_SESSION: "Extend",
                              RESUME_SESSION: "Resume",
                              CLOSE_SESSION: "Close session",
                              CANCEL_SESSION: "Cancel",
                            }[a]
                          }
                        </button>
                      ))}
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
