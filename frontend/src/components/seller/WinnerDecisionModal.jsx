import { useState } from 'react';
import { approveListingWinner, rejectListingWinner } from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function WinnerDecisionModal({ open, onClose, onSaved, listing, decision = 'approve' }) {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const rejecting = decision === 'reject';
  const submit = async () => { setBusy(true); setError(''); try { if (rejecting) await rejectListingWinner(listing.listingId); else await approveListingWinner(listing.listingId); onSaved?.(); onClose(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return <ModalFrame open={open} onClose={onClose} labelledBy="winner-decision-title"><h2 id="winner-decision-title">{rejecting ? 'Reject winner?' : 'Approve winner?'}</h2><p>Listing #{listing?.listingId} for lot #{listing?.lotId}.</p>{rejecting && <p className="seller-notice">Rejecting returns this lot to AVAILABLE so it can be assigned to another draft session.</p>}{error && <p role="alert" className="seller-error">{error}</p>}<div className="modal-actions"><button className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy} onClick={submit}>{busy ? 'Saving…' : rejecting ? 'Reject winner' : 'Approve winner'}</button></div></ModalFrame>;
}
