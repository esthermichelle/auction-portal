import React from "react";
import { formatDate, formatMoney } from "./adminFormat.js";
export function EscalationsTab({
  escalations = [],
  loading,
  error,
  onApproveWin,
  onRejectWin,
}) {
  if (loading)
    return <div className="empty-card">Loading escalated approvals…</div>;
  if (error)
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );
  if (!escalations.length)
    return (
      <div className="empty-card">No escalated winner approvals pending.</div>
    );
  return (
    <section aria-label="Escalated winner approvals" className="session-list">
      {escalations.map((x) => (
        <article key={x.listingId} className="session-card">
          <header className="session-card__header">
            <div>
              <h3 className="session-card__title">{x.lotTitle}</h3>
              <p className="session-card__sub">
                {x.sessionTitle} · Seller: {x.sellerName || "—"} · Listing #
                {x.listingId}
              </p>
            </div>
            <span>{x.approvalStatus}</span>
          </header>
          <dl className="detail-grid">
            <div>
              <dt>Winning bidder</dt>
              <dd>{x.winnerLabel || `Bidder #${x.winnerBidderId}`}</dd>
            </div>
            <div>
              <dt>Winning bid</dt>
              <dd>{formatMoney(x.winningPrice)}</dd>
            </div>
            <div>
              <dt>Starting price</dt>
              <dd>{formatMoney(x.startingPrice)}</dd>
            </div>
            <div>
              <dt>Escalated</dt>
              <dd>{formatDate(x.escalatedAt)}</dd>
            </div>
            <div>
              <dt>Reason</dt>
              <dd>{x.escalationReason || "—"}</dd>
            </div>
          </dl>
          {x.approvalStatus === "PENDING" && (
            <div className="admin-actions-cell">
              <button className="btn btn--gold" onClick={() => onApproveWin(x)}>
                Approve win on behalf of seller
              </button>
              <button
                className="btn btn--danger"
                onClick={() => onRejectWin(x)}
              >
                Reject win on behalf of seller
              </button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
