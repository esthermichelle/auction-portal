import { useEffect, useState } from 'react';
import { issueListingReleasePass, verifyReleasePassCode } from '../../api/seller.js';
import { getErrorMessage } from '../../api/client.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function ReleasePassModal({ open, onClose, onSaved, listing }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setError('');
  }, [open, listing?.listingId]);

  async function issue() {
    if (!listing?.listingId) return;
    setBusy(true);
    setError('');
    try {
      await issueListingReleasePass(listing.listingId);
      await onSaved?.();
      onClose();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not issue this release pass.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      labelledBy="release-pass-title"
    >
      <h2 id="release-pass-title">Issue release pass?</h2>
      <p>Issue a yard release pass for paid listing #{listing?.listingId}, lot #{listing?.lotId}?</p>
      {error ? <p role="alert" className="seller-error">{error}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn btn--outline" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={issue}>
          {busy ? 'Issuing…' : 'Issue pass'}
        </button>
      </div>
    </ModalFrame>
  );
}

export function VerifyReleasePassForm({ onVerified }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const pass = await verifyReleasePassCode(code);
      onVerified(pass);
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not verify release pass code.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="seller-verify-form" onSubmit={submit}>
      <h3>Verify release pass code</h3>
      <label>Pass code
        <input
          value={code}
          onChange={(event) => {
            setCode(event.target.value.toUpperCase());
            setError('');
          }}
          placeholder="RP-XXXXXXXXXXXX"
          required
          pattern="RP-[0-9A-F]{12}"
        />
      </label>
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? 'Checking…' : error ? 'Retry verification' : 'Verify code'}
      </button>
      {error ? <p role="alert" className="seller-error">{error}</p> : null}
    </form>
  );
}
