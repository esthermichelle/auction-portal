import { useState } from 'react';
import { ModalFrame } from './ModalFrame.jsx';
import { minimumNextBid, validateBidAmount } from '../../api/bidder.js';

function formatAmount(value) {
  return Number(value).toLocaleString('en-US');
}

export function BidModal({
  open,
  onClose,
  listing,
  onSubmit,
  submitting,
  error,
  requireSelfOutbidConfirm = false,
}) {
  const [amount, setAmount] = useState('');
  const [localError, setLocalError] = useState('');
  const [confirmSelfOutbid, setConfirmSelfOutbid] = useState(false);

  if (!open || !listing) return null;

  const startingPrice = listing.startingPrice || 0;
  const currentHighest = listing.highestBid || 0;
  const minIncrement = listing.minBidIncrement || 0;
  const minNext = minimumNextBid(listing);
  const isSelfOutbid =
    listing.isUserHighest === true || Boolean(requireSelfOutbidConfirm);

  function handleSubmit(event) {
    event.preventDefault();
    const trimmed = String(amount).trim();
    if (trimmed === '') {
      setLocalError('Enter a numeric bid amount.');
      return;
    }
    const value = Number(trimmed);
    const validation = validateBidAmount(listing, value);
    if (!validation.valid) {
      setLocalError(validation.error);
      return;
    }
    if (isSelfOutbid && !confirmSelfOutbid) {
      setLocalError('Confirm that you want to raise your own highest bid.');
      return;
    }
    setLocalError('');
    if (typeof onSubmit === 'function') {
      onSubmit(value, {
        confirmSelfOutbid: Boolean(isSelfOutbid && confirmSelfOutbid),
      });
    }
  }

  function quickSet(value) {
    setAmount(String(value));
    setLocalError('');
  }

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      dismissible={!submitting}
      labelledBy="bid-modal-title"
    >
      <h2 id="bid-modal-title">Place bid</h2>
      <p className="table-sub">{listing.title}</p>

      <dl className="detail-grid">
        <div>
          <dt>Current highest bid</dt>
          <dd>{formatAmount(currentHighest)}</dd>
        </div>
        <div>
          <dt>Starting price</dt>
          <dd>{formatAmount(startingPrice)}</dd>
        </div>
        <div>
          <dt>Minimum bid increment</dt>
          <dd>{formatAmount(minIncrement)}</dd>
        </div>
        <div>
          <dt>Minimum valid next bid</dt>
          <dd>{formatAmount(minNext)}</dd>
        </div>
      </dl>

      <form onSubmit={handleSubmit}>
        <label>
          Bid amount
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={amount}
            disabled={submitting}
            onChange={(event) => {
              setAmount(event.target.value);
              setLocalError('');
            }}
          />
        </label>
        {isSelfOutbid ? (
          <label className="bid-modal__self-outbid-confirm">
            <input
              type="checkbox"
              checked={confirmSelfOutbid}
              disabled={submitting}
              onChange={(event) => setConfirmSelfOutbid(event.target.checked)}
            />
            I understand that I am increasing my own highest bid.
          </label>
        ) : null}
        {minIncrement > 0 ? (
          <div className="filter-bar">
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={submitting}
              onClick={() => quickSet(minNext)}
            >
              Min ({formatAmount(minNext)})
            </button>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={submitting}
              onClick={() => quickSet(minNext + minIncrement)}
            >
              Min + increment
            </button>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={submitting}
              onClick={() => quickSet(minNext + minIncrement * 2)}
            >
              Min + 2 increments
            </button>
          </div>
        ) : null}
        {localError ? (
          <p className="alert alert--error" role="alert">
            {localError}
          </p>
        ) : null}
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
            className="btn btn--primary"
            disabled={submitting}
          >
            {submitting ? 'Placing bid…' : 'Submit bid'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
