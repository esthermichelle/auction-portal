import { useEffect, useState } from 'react';
import { addItemToSellerLot, updateSellerItem } from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function ItemEditModal({ open, onClose, onSaved, lot, item = null }) {
  const isScrap = lot?.lotType === 'SCRAP';
  const [form, setForm] = useState({ description: '', photoUrl: '', chassisNumber: '', engineCc: '', condition: '', materialType: '', estimatedWeight: '' });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { setForm({ description: item?.description || '', photoUrl: item?.photoUrl || '', chassisNumber: item?.chassisNumber || '', engineCc: item?.engineCc || '', condition: item?.condition || '', materialType: item?.materialType || '', estimatedWeight: item?.estimatedWeight || '' }); setError(''); }, [item, open]);
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  const submit = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '')); if (item) await updateSellerItem(item.itemId, body); else await addItemToSellerLot(lot.lotId, { ...body, itemType: isScrap ? 'SCRAP' : 'CAR' }); onSaved?.(); onClose(); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <ModalFrame open={open} onClose={onClose} labelledBy="item-edit-title"><form onSubmit={submit}><h2 id="item-edit-title">{item ? 'Edit inventory item' : 'Add inventory item'}</h2>
    <label>Description<input required value={form.description} onChange={(e) => set('description', e.target.value)} /></label><label>Photo URL<input type="url" value={form.photoUrl} onChange={(e) => set('photoUrl', e.target.value)} /></label>
    {isScrap ? <><label>Material type<input required value={form.materialType} onChange={(e) => set('materialType', e.target.value)} /></label><label>Estimated weight<input required inputMode="decimal" value={form.estimatedWeight} onChange={(e) => set('estimatedWeight', e.target.value)} /></label></> : <><label>Chassis number<input required value={form.chassisNumber} onChange={(e) => set('chassisNumber', e.target.value)} /></label><label>Engine CC<input type="number" min="1" value={form.engineCc} onChange={(e) => set('engineCc', e.target.value)} /></label><label>Condition<input value={form.condition} onChange={(e) => set('condition', e.target.value)} /></label></>}
    {error && <p role="alert" className="seller-error">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button></div>
  </form></ModalFrame>;
}
