import { useEffect, useState } from 'react';
import {
  addItemToSellerLot,
  fetchGovernmentBodies,
  updateSellerItem,
  validateItemForm,
} from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

export function ItemEditModal({ open, onClose, onSaved, lot, item = null }) {
  const isScrap = lot?.lotType === 'SCRAP';
  const [form, setForm] = useState({ description: '', photoUrl: '', chassisNumber: '', engineCc: '', condition: '', materialType: '', estimatedWeight: '' });
  const [bodies, setBodies] = useState([]);
  const [bodyId, setBodyId] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setForm({ description: item?.description || '', photoUrl: item?.photoUrl || '', chassisNumber: item?.chassisNumber || '', engineCc: item?.engineCc ?? '', condition: item?.condition || '', materialType: item?.materialType || '', estimatedWeight: item?.estimatedWeight || '' });
    setBodyId(item?.bodyId || '');
    setError('');
    setBusy(false);
    fetchGovernmentBodies().then((rows) => {
      if (active) setBodies(rows);
    }).catch((err) => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [item, open]);
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  const submit = async (e) => {
    e.preventDefault();
    const errors = validateItemForm(form, isScrap);
    if (Object.keys(errors).length) {
      setError(Object.values(errors)[0]);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = buildItemMutationPayload({ ...form, bodyId }, isScrap, Boolean(item));
      if (item) await updateSellerItem(item.itemId, body);
      else await addItemToSellerLot(lot.lotId, body);
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return <ModalFrame open={open} onClose={onClose} labelledBy="item-edit-title"><form onSubmit={submit}><h2 id="item-edit-title">{item ? 'Edit inventory item' : 'Add inventory item'}</h2>
    <label>Description<input required value={form.description} onChange={(e) => set('description', e.target.value)} /></label><label>Photo URL<input type="url" value={form.photoUrl} onChange={(e) => set('photoUrl', e.target.value)} /></label>
    <label>Government body (optional)<select value={bodyId} onChange={(e) => setBodyId(e.target.value)}><option value="">None</option>{bodies.map((body) => <option key={body.bodyId} value={body.bodyId}>{body.bodyName}</option>)}</select></label>
    {isScrap ? <><label>Material type<input required value={form.materialType} onChange={(e) => set('materialType', e.target.value)} /></label><label>Estimated weight<input required inputMode="decimal" value={form.estimatedWeight} onChange={(e) => set('estimatedWeight', e.target.value)} /></label></> : <><label>Chassis number<input required value={form.chassisNumber} onChange={(e) => set('chassisNumber', e.target.value)} /></label><label>Engine CC<input type="number" min="1" value={form.engineCc} onChange={(e) => set('engineCc', e.target.value)} /></label><label>Condition<input value={form.condition} onChange={(e) => set('condition', e.target.value)} /></label></>}
    {error && <p role="alert" className="seller-error">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button></div>
  </form></ModalFrame>;
}

function buildItemMutationPayload(form, isScrap, isEdit) {
  const nullable = (value) => {
    const trimmed = String(value ?? '').trim();
    return trimmed === '' ? null : trimmed;
  };
  const common = {
    description: String(form.description || '').trim(),
    photoUrl: nullable(form.photoUrl),
    bodyId: nullable(form.bodyId),
  };
  if (isScrap) {
    return {
      ...(isEdit ? {} : { itemType: 'SCRAP' }),
      ...common,
      materialType: String(form.materialType || '').trim(),
      estimatedWeight: String(form.estimatedWeight ?? '').trim(),
    };
  }
  const engine = String(form.engineCc ?? '').trim();
  return {
    ...(isEdit ? {} : { itemType: 'CAR' }),
    ...common,
    chassisNumber: String(form.chassisNumber || '').trim(),
    engineCc: engine === '' ? null : Number(engine),
    condition: nullable(form.condition),
  };
}
