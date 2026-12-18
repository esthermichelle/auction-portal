import { ModalFrame } from './ModalFrame.jsx';
import { formatMoney } from '../../utils/format.js';

export function PayModal({
  open,
  onClose,
  win,
  installment,
  onSubmit,
  submitting,
  error,
}) {
  if (!open || !win) return null;

  function handleSubmit(event) {
    event.preventDefault();
    if (typeof onSubmit === 'function') {
      onSubmit();
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      dismissible={!submitting}
      labelledBy="pay-modal-title"
    >
      <h2 id="pay-modal-title">Pay installment</h2>
      <dl className="detail-grid">
        <div>
          <dt>Winning amount</dt>
          <dd>{formatMoney(win.winningBid)}</dd>
        </div>
        <div>
          <dt>Balance due</dt>
          <dd>{formatMoney(installment?.amount)}</dd>
        </div>
        <div><dt>Installment</dt><dd>{installment?.paymentType === 'DOWN_PAYMENT' ? '30% Down Payment' : '70% Final Balance'}</dd></div>
      </dl>
      <p className="alert alert--info" role="note">Simulated payment (ledger only — no real bank/card transfer).</p>
      <form onSubmit={handleSubmit}>
        {error ? (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="modal-actions">
          <button
            type="button"
            className="btn btn--outline"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn--gold"
            disabled={submitting}
          >
            {submitting ? 'Processing payment…' : 'Confirm payment'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
