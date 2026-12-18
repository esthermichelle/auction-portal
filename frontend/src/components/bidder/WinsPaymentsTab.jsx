import { formatDate, formatMoney } from '../../utils/format.js';
import { PaginationControls } from './PaginationControls.jsx';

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

export function WinsPaymentsTab({ wins, loading, error, onPayRequest, onInstallmentPayRequest, onReceiptRequest, canSettle = () => false, readOnly = false, pagination, onPageChange }) {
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
                <dt>Remaining balance</dt>
                <dd>{formatMoney(win.balanceDue)}</dd>
              </div>
            </dl>
            <h4>Installments</h4>
            {win.installments?.length ? win.installments.map((installment) => (
              <section className="installment-row" key={installment.paymentId}>
                <dl className="detail-grid">
                  <div><dt>Installment</dt><dd>{installment.paymentType === 'DOWN_PAYMENT' ? '30% Down Payment' : '70% Final Balance'}</dd></div>
                  <div><dt>Amount</dt><dd>{formatMoney(installment.amount)}</dd></div>
                  <div><dt>Due date</dt><dd>{formatDate(installment.dueDate)}</dd></div>
                  <div><dt>Status</dt><dd>{installment.paymentStatus}</dd></div>
                  <div><dt>Payment reference</dt><dd>{installment.transactionReference || '—'}</dd></div>
                </dl>
                <button type="button" className="btn btn--outline btn--sm" onClick={() => onReceiptRequest?.(installment.paymentId)}>View receipt</button>
                {canSettle(installment) ? (
                  <button type="button" className="btn btn--gold btn--sm" disabled={readOnly} onClick={() => onInstallmentPayRequest?.(installment.paymentId)}>Pay installment</button>
                ) : null}
              </section>
            )) : <p>No installments have been created for this listing yet.</p>}
          </article>
        );
      })}
      <PaginationControls pagination={pagination} onPageChange={onPageChange} label="Wins" />
    </div>
  );
}
