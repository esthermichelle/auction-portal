import { useState } from 'react';
import { ModalFrame } from './ModalFrame.jsx';
import { formatMoney } from '../../utils/format.js';

const PAY_CHANNELS = ['CARD', 'BANK_TRANSFER'];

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
          <select value={channel} onChange={(event) => setChannel(event.target.value)}>
            {PAY_CHANNELS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reference (optional)
          <input
            type="text"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder="Simulated reference"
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
