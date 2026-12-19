import React from 'react';
import { formatDate, formatMoney } from './adminFormat.js';

function getApprovalBadgeClass(status) {
  if (status === 'APPROVED') return 'badge badge--open';
  if (status === 'REJECTED') return 'badge badge--closed';
  if (status === 'PENDING') return 'badge badge--warning';
  return 'badge badge--neutral';
}

export function EscalationsTab({
  escalations = [],
  loading,
  error,
  onApproveWin,
  onRejectWin,
  readOnly = false,
}) {
  if (loading)
    return <div className="empty-card">Loading winner approvals…</div>;
  if (error)
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );
  if (!escalations.length)
    return (
      <div className="empty-card">{readOnly ? 'No winner approvals pending.' : 'No escalated winner approvals pending.'}</div>
    );

  return (
    <section aria-label="Escalated winner approvals" className="session-list">
      {escalations.map((escalation) => (
        <article key={escalation.listingId} className="session-card">
          <header className="session-card__header">
            <div>
              <h3 className="session-card__title">{escalation.lotTitle}</h3>
              <p className="session-card__sub">
                {escalation.sessionTitle} · Seller:{' '}
                {escalation.sellerName || '—'} · Listing #{escalation.listingId}
              </p>
            </div>
            <span className={getApprovalBadgeClass(escalation.approvalStatus)}>
              {escalation.approvalStatus}
            </span>
          </header>
          <dl className="detail-grid">
            <div>
              <dt>Winning bidder</dt>
              <dd>
                {escalation.winnerLabel ||
                  `Bidder #${escalation.winnerBidderId}`}
              </dd>
            </div>
            <div>
              <dt>Winning bid</dt>
              <dd>{formatMoney(escalation.winningPrice)}</dd>
            </div>
            <div>
              <dt>Starting price</dt>
              <dd>{formatMoney(escalation.startingPrice)}</dd>
            </div>
            <div>
              <dt>{readOnly ? 'Win date' : 'Escalated'}</dt>
              <dd>{formatDate(escalation.escalatedAt)}</dd>
            </div>
            {!readOnly && (
              <div>
                <dt>Reason</dt>
                <dd>{escalation.escalationReason || '—'}</dd>
              </div>
            )}
            {escalation.approvalStatus !== 'PENDING' && (
              <>
                <div>
                  <dt>Decision reason</dt>
                  <dd>{escalation.decisionReason || '—'}</dd>
                </div>
                <div>
                  <dt>Decided</dt>
                  <dd>{formatDate(escalation.decidedAt)}</dd>
                </div>
              </>
            )}
          </dl>
          {!readOnly && escalation.approvalStatus === 'PENDING' && (
            <div className="admin-actions-cell">
              <button
                type="button"
                className="btn btn--gold"
                onClick={() => onApproveWin(escalation)}
              >
                Approve win on behalf of seller
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => onRejectWin(escalation)}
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
