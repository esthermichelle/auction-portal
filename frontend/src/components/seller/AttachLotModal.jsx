import { useEffect, useMemo, useState } from 'react';
import {
  attachLotToSession,
  fetchSellerLots,
  isLotCompatibleWithSession,
  updateDraftListing,
  validateListingPricing,
} from '../../api/seller.js';
import { getErrorMessage } from '../../api/client.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function AttachLotModal({ open, onClose, onSaved, session, listing = null, initialLotId = '' }) {
  const [lots, setLots] = useState([]);
  const [lotId, setLotId] = useState('');
  const [form, setForm] = useState({ startingPrice: '', minBidIncrement: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setLotId(initialLotId || '');
    setForm({
      startingPrice: listing?.startingPrice != null ? String(listing.startingPrice) : '',
      minBidIncrement: listing?.minBidIncrement != null ? String(listing.minBidIncrement) : '',
    });
    setError('');
    if (!listing) {
      fetchSellerLots({ lotStatus: 'AVAILABLE' })
        .then((rows) => { if (active) setLots(rows); })
        .catch((caughtError) => {
          if (active) setError(getErrorMessage(caughtError, 'Could not load available lots.'));
        });
    }
    return () => { active = false; };
  }, [open, listing, initialLotId]);

  const compatible = useMemo(
    () => lots.filter((lot) => isLotCompatibleWithSession(lot.lotType, session?.sessionType)),
    [lots, session],
  );

  async function submit(event) {
    event.preventDefault();
    const errors = validateListingPricing(form, session?.depositAmount);
    if (Object.keys(errors).length) {
      setError(Object.values(errors)[0]);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (listing) await updateDraftListing(session.sessionId, listing.listingId, form);
      else await attachLotToSession(session.sessionId, { lotId, ...form });
      await onSaved?.();
      onClose();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, 'Could not save listing details.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      labelledBy="attach-lot-title"
    >
      <form onSubmit={submit}>
        <h2 id="attach-lot-title">{listing ? 'Edit listing pricing' : 'Assign / re-list a lot'}</h2>
        {!listing ? (
          <label>Available lot
            <select required value={lotId} onChange={(event) => setLotId(event.target.value)}>
              <option value="">Choose a compatible lot</option>
              {compatible.map((lot) => <option key={lot.lotId} value={lot.lotId}>#{lot.lotId} — {lot.lotType} — {lot.storageSite?.yardName}</option>)}
            </select>
          </label>
        ) : null}
        <label>Starting price
          <input required inputMode="decimal" value={form.startingPrice} onChange={(event) => setForm({ ...form, startingPrice: event.target.value })} />
        </label>
        <label>Minimum bid increment
          <input required inputMode="decimal" value={form.minBidIncrement} onChange={(event) => setForm({ ...form, minBidIncrement: event.target.value })} />
        </label>
        {error ? <p role="alert" className="seller-error">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn--outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy || (!listing && !lotId)}>
            {busy ? 'Saving…' : listing ? 'Save pricing' : 'Assign lot'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
