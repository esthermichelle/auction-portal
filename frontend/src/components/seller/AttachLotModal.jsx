import { useEffect, useMemo, useState } from 'react';
import { attachLotToSession, fetchSellerLots, isLotCompatibleWithSession, updateDraftListing, validateListingPricing } from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function AttachLotModal({ open, onClose, onSaved, session, listing = null, initialLotId = '' }) {
  const [lots, setLots] = useState([]); const [lotId, setLotId] = useState(''); const [form, setForm] = useState({ startingPrice: '', minBidIncrement: '' });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setLotId(initialLotId || '');
    setForm({ startingPrice: listing?.startingPrice != null ? String(listing.startingPrice) : '', minBidIncrement: listing?.minBidIncrement != null ? String(listing.minBidIncrement) : '' });
    setError('');
    if (!listing) {
      fetchSellerLots({ lotStatus: 'AVAILABLE' })
        .then((rows) => { if (active) setLots(rows); })
        .catch((err) => { if (active) setError(err.message); });
    }
    return () => { active = false; };
  }, [open, listing, initialLotId]);
  const compatible = useMemo(() => lots.filter((l) => isLotCompatibleWithSession(l.lotType, session?.sessionType)), [lots, session]);
  const submit = async (e) => { e.preventDefault(); const errors = validateListingPricing(form, session?.depositAmount); if (Object.keys(errors).length) { setError(Object.values(errors)[0]); return; } setBusy(true); setError(''); try { if (listing) await updateDraftListing(session.sessionId, listing.listingId, form); else await attachLotToSession(session.sessionId, { lotId, ...form }); onSaved?.(); onClose(); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <ModalFrame open={open} onClose={onClose} labelledBy="attach-lot-title"><form onSubmit={submit}><h2 id="attach-lot-title">{listing ? 'Edit listing pricing' : 'Assign / re-list a lot'}</h2>
    {!listing && <label>Available lot<select required value={lotId} onChange={(e) => setLotId(e.target.value)}><option value="">Choose a compatible lot</option>{compatible.map((l) => <option key={l.lotId} value={l.lotId}>#{l.lotId} · {l.lotType} · {l.storageSite?.yardName}</option>)}</select></label>}
    <label>Starting price<input required inputMode="decimal" value={form.startingPrice} onChange={(e) => setForm({ ...form, startingPrice: e.target.value })} /></label><label>Minimum bid increment<input required inputMode="decimal" value={form.minBidIncrement} onChange={(e) => setForm({ ...form, minBidIncrement: e.target.value })} /></label>
    {error && <p role="alert" className="seller-error">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy || (!listing && !lotId)}>{busy ? 'Saving…' : listing ? 'Save pricing' : 'Assign lot'}</button></div>
  </form></ModalFrame>;
}
