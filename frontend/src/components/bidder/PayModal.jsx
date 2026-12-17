import { useState } from 'react';
import { ModalFrame } from './ModalFrame.jsx';
import { formatMoney } from '../../utils/format.js';
import { isMockMode } from '../../api/bidder.js';

const PAYMENT_METHOD_LABELS = {
  BANK_TRANSFER: 'Bank transfer',
  CARD: 'Card',
};
const PAY_CHANNELS = Object.keys(PAYMENT_METHOD_LABELS);

export function PayModal({
  open,
  onClose,
  win,
  onSubmit,
  submitting,
  error,
}) {
  const [channel, setChannel] = useState(PAY_CHANNELS[0]);
  const [reference, setReference] = useState('');

  if (!open || !win) return null;

  function handleSubmit(event) {
    event.preventDefault();
    if (typeof onSubmit === 'function') {
      onSubmit({ channel, reference: reference.trim() || null });
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      dismissible={!submitting}
      labelledBy="pay-modal-title"
    >
      <h2 id="pay-modal-title">Pay for win</h2>
      <dl className="detail-grid">
        <div>
          <dt>Winning amount</dt>
          <dd>{formatMoney(win.winningBid)}</dd>
        </div>
        <div>
          <dt>Balance due</dt>
          <dd>{formatMoney(win.balanceDue)}</dd>
        </div>
      </dl>
      <form onSubmit={handleSubmit}>
        <label>
          Payment channel
          <select
            value={channel}
            disabled={submitting}
            onChange={(event) => setChannel(event.target.value)}
          >
            {PAY_CHANNELS.map((option) => (
              <option key={option} value={option}>
                {PAYMENT_METHOD_LABELS[option] ?? option}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reference (optional)
          <input
            type="text"
            value={reference}
            disabled={submitting}
            onChange={(event) => setReference(event.target.value)}
            placeholder={isMockMode() ? 'Simulated reference' : 'Payment reference'}
          />
        </label>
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
