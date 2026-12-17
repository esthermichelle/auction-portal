import { formatDate, formatMoney } from '../../utils/format.js';

const SELLER_APPROVAL_LABELS = {
  APPROVED: 'Approved',
  PENDING_APPROVAL: 'Pending approval',
  REJECTED: 'Rejected',
};

function sellerApprovalLabel(status) {
  if (SELLER_APPROVAL_LABELS[status]) return SELLER_APPROVAL_LABELS[status];
  return String(status || '—')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

function winBadgeMeta(win) {
  if (win.paymentStatus === 'PAID') {
    return { label: 'Paid', className: 'badge badge--open' };
  }
  if (win.sellerApproval === 'REJECTED') {
    return { label: 'Rejected', className: 'badge badge--closed' };
  }
  if (win.sellerApproval === 'APPROVED') {
    return { label: 'Awaiting payment', className: 'badge badge--warning' };
  }
  return { label: 'Pending approval', className: 'badge badge--warning' };
}

export function WinsPaymentsTab({ wins, loading, error, onPayRequest }) {
  if (loading) {
    return <div className="empty-card bidder-loading">Loading wins…</div>;
  }
  if (error) {
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );
  }
  if (!wins || wins.length === 0) {
    return <div className="empty-card">No wins yet.</div>;
  }
  return (
    <div className="session-list">
      {wins.map((win) => {
        const canPay =
          win.sellerApproval === 'APPROVED' && win.paymentStatus !== 'PAID';
        const badge = winBadgeMeta(win);
        return (
          <article key={win.winId} className="session-card">
            <header className="session-card__header">
              <div>
                <h3 className="session-card__title">{win.itemTitle}</h3>
                <p className="session-card__sub">{win.sessionTitle}</p>
              </div>
              <span className={badge.className}>{badge.label}</span>
            </header>
            <dl className="detail-grid">
              <div>
                <dt>Winning bid</dt>
                <dd>{formatMoney(win.winningBid)}</dd>
              </div>
              <div>
                <dt>Deposit applied</dt>
                <dd>{formatMoney(win.depositApplied)}</dd>
              </div>
              <div>
                <dt>Remaining balance</dt>
                <dd>{formatMoney(win.balanceDue)}</dd>
              </div>
              <div>
                <dt>Seller approval</dt>
                <dd>{sellerApprovalLabel(win.sellerApproval)}</dd>
              </div>
              <div>
                <dt>Payment deadline</dt>
                <dd>{formatDate(win.paymentDeadline)}</dd>
              </div>
            </dl>
            {canPay ? (
              <button
                type="button"
                className="btn btn--gold"
                onClick={() => onPayRequest && onPayRequest(win.winId)}
              >
                Pay Now
              </button>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
