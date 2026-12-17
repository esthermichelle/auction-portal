import React, { useEffect, useState } from "react";
import { formatDate } from "./adminFormat.js";
export function UsersVerificationTab({
  users = [],
  listLoading,
  listError,
  refreshTick,
  onLookupUser,
  onVerificationDecision,
  onStatusChange,
}) {
  const [id, setId] = useState(""),
    [lookup, setLookup] = useState(null),
    [err, setErr] = useState(""),
    [filter, setFilter] = useState("ALL");
  useEffect(() => {
    if (lookup && refreshTick) {
      onLookupUser(lookup.userId)
        .then(setLookup)
        .catch(() => {});
    }
  }, [refreshTick]);
  async function submit(e) {
    e.preventDefault();
    try {
      setErr("");
      setLookup(await onLookupUser(id.trim()));
    } catch (x) {
      setLookup(null);
      setErr(x.message || "User not found.");
    }
  }
  const rows = users.filter(
    (u) =>
      filter !== "PENDING" ||
      (u.userRole === "BIDDER" && u.verificationStatus === "PENDING"),
  );
  function actions(u) {
    return (
      <div className="admin-actions-cell">
        {u.userRole === "BIDDER" && u.verificationStatus !== "VERIFIED" && (
          <button
            className="btn btn--primary btn--sm"
            onClick={() => onVerificationDecision(u, "VERIFIED")}
          >
            Verify
          </button>
        )}
        {u.userRole === "BIDDER" && u.verificationStatus !== "REJECTED" && (
          <button
            className="btn btn--outline btn--sm"
            onClick={() => onVerificationDecision(u, "REJECTED")}
          >
            Reject verification
          </button>
        )}
        {u.userRole !== "ADMIN" && u.accountStatus !== "SUSPENDED" && (
          <button
            className="btn btn--outline btn--sm"
            onClick={() => onStatusChange(u, "SUSPENDED")}
          >
            Suspend
          </button>
        )}
        {u.userRole !== "ADMIN" && u.accountStatus !== "BANNED" && (
          <button
            className="btn btn--danger btn--sm"
            onClick={() => onStatusChange(u, "BANNED")}
          >
            Ban
          </button>
        )}
        {u.userRole !== "ADMIN" && u.accountStatus !== "ACTIVE" && (
          <button
            className="btn btn--primary btn--sm"
            onClick={() => onStatusChange(u, "ACTIVE")}
          >
            Activate
          </button>
        )}
      </div>
    );
  }
  return (
    <section aria-label="Users and bidder verification">
      <form className="filter-bar" onSubmit={submit}>
        <input
          className="filter-input"
          aria-label="Lookup user by ID"
          placeholder="Look up user by ID"
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
        <button className="btn btn--primary btn--sm" disabled={!id.trim()}>
          Fetch user
        </button>
      </form>
      {err && (
        <p className="alert alert--error" role="alert">
          {err}
        </p>
      )}
      {lookup && (
        <article className="session-card">
          <h3>
            User #{lookup.userId} — {lookup.username}
          </h3>
          <p>
            {lookup.email} · {lookup.userRole}
          </p>
          <p>
            {lookup.companyName ||
              [lookup.fname, lookup.lname].filter(Boolean).join(" ") ||
              "—"}{" "}
            · {formatDate(lookup.createdAt)}
          </p>
          {actions(lookup)}
        </article>
      )}
      <div className="admin-toolbar">
        <h3 className="admin-section-title">
          User Directory &amp; Verification Queue
        </h3>
        <select
          className="filter-select"
          aria-label="Filter user directory"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="ALL">All users</option>
          <option value="PENDING">Pending bidder verifications</option>
        </select>
      </div>
      {listLoading ? (
        <div className="empty-card">Loading users…</div>
      ) : listError ? (
        <div className="alert alert--info" role="status">
          {listError} Use the User ID lookup above to manage individual accounts
          via <code>GET /api/users/:userId</code>.
        </div>
      ) : !rows.length ? (
        <div className="empty-card">No users match this filter.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role / Type</th>
                <th>Verification</th>
                <th>Account Status</th>
                <th>Details</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.userId}>
                  <td>
                    <strong>#{u.userId}</strong> {u.username}
                    <div className="table-sub">{u.email}</div>
                  </td>
                  <td>
                    {u.userRole}
                    {u.bidderType && ` · ${u.bidderType}`}
                  </td>
                  <td>{u.verificationStatus || "—"}</td>
                  <td>{u.accountStatus}</td>
                  <td>
                    {u.companyName ||
                      [u.fname, u.lname].filter(Boolean).join(" ") ||
                      u.department ||
                      "—"}
                    {u.taxCardExpiryDate && (
                      <div className="table-sub">
                        Tax exp: {formatDate(u.taxCardExpiryDate)}
                      </div>
                    )}
                  </td>
                  <td>{actions(u)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
