import { useState } from 'react';
import { issueListingReleasePass, verifyReleasePassCode } from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function ReleasePassModal({ open, onClose, onSaved, listing }) {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const issue = async () => { setBusy(true); setError(''); try { await issueListingReleasePass(listing.listingId); onSaved?.(); onClose(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return <ModalFrame open={open} onClose={onClose} labelledBy="release-pass-title"><h2 id="release-pass-title">Issue release pass?</h2><p>Issue a yard release pass for paid listing #{listing?.listingId}, lot #{listing?.lotId}?</p>{error && <p role="alert" className="seller-error">{error}</p>}<div className="modal-actions"><button className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy} onClick={issue}>{busy ? 'Issuing…' : 'Issue pass'}</button></div></ModalFrame>;
}

export function VerifyReleasePassForm({ onVerified }) {
  const [code, setCode] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (event) => { event.preventDefault(); setBusy(true); setError(''); try { const pass = await verifyReleasePassCode(code); onVerified(pass); } catch (e) { setError(e.message); onVerified(null); } finally { setBusy(false); } };
  return <form className="seller-verify-form" onSubmit={submit}><h3>Verify release pass code</h3><label>Pass code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="RP-XXXXXXXXXXXX" required pattern="RP-[0-9A-F]{12}" /></label><button className="btn btn--primary" disabled={busy}>{busy ? 'Checking…' : 'Verify code'}</button>{error && <p role="alert" className="seller-error">{error}</p>}</form>;
}
