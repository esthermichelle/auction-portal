import { useEffect, useState } from 'react';
import { approveListingWinner, rejectListingWinner } from '../../api/seller.js';
import { getErrorMessage } from '../../api/client.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function WinnerDecisionModal({ open, onClose, onSaved, listing, decision = 'approve' }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const rejecting = decision === 'reject';

  useEffect(() => {
    if (open) setError('');
  }, [open, listing?.listingId, decision]);

  async function submit() {
    if (!listing?.listingId) return;
    setBusy(true);
    setError('');
    try {
      if (rejecting) await rejectListingWinner(listing.listingId);
      else await approveListingWinner(listing.listingId);
      await onSaved?.();
      onClose();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not update this winner decision.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      labelledBy="winner-decision-title"
    >
      <h2 id="winner-decision-title">{rejecting ? 'Reject winner?' : 'Approve winner?'}</h2>
      <p>Listing #{listing?.listingId} for lot #{listing?.lotId}.</p>
      {rejecting ? <p className="seller-notice">Rejecting returns this lot to AVAILABLE so it can be assigned to another draft session.</p> : null}
      {error ? <p role="alert" className="seller-error">{error}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn btn--outline" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={submit}>
          {busy ? 'Saving…' : rejecting ? 'Reject winner' : 'Approve winner'}
        </button>
      </div>
    </ModalFrame>
  );
}
