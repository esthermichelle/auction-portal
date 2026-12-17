import { useEffect, useState } from 'react';
import {
  createSellerLot,
  fetchGovernmentBodies,
  fetchStorageSites,
  validateLotForm,
} from '../../api/seller.js';
import { ModalFrame } from '../ModalFrame.jsx';

const carRow = () => ({ itemType: 'CAR', description: '', photoUrl: '', bodyId: '', chassisNumber: '', engineCc: '', condition: '' });
const scrapRow = () => ({ itemType: 'SCRAP', description: '', photoUrl: '', bodyId: '', materialType: '', estimatedWeight: '' });

export function LotFormModal({ open, onClose, onSaved }) {
  const [lotType, setLotType] = useState('SINGLE'); const [yardId, setYardId] = useState('');
  const [items, setItems] = useState([carRow()]); const [sites, setSites] = useState([]); const [bodies, setBodies] = useState([]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setLotType('SINGLE');
    setYardId('');
    setItems([carRow()]);
    setError('');
    setBusy(false);
    Promise.all([fetchStorageSites(), fetchGovernmentBodies()])
      .then(([nextSites, nextBodies]) => {
        if (!active) return;
        setSites(nextSites);
        setBodies(nextBodies);
        setYardId(nextSites[0]?.yardId || '');
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => { active = false; };
  }, [open]);
  const changeType = (type) => { setLotType(type); setItems([type === 'SCRAP' ? scrapRow() : carRow(), ...(type === 'BULK' ? [carRow()] : [])]); };
  const update = (index, key, value) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, [key]: value } : row));
  const submit = async (event) => {
    event.preventDefault(); const errors = validateLotForm({ lotType, yardId, items });
    if (Object.keys(errors).length) { setError(Object.values(errors)[0]); return; }
    setBusy(true); setError('');
    try { await createSellerLot({ lotType, yardId, items: items.map((item) => buildLotItemPayload(item, lotType)) }); onSaved?.(); onClose(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return <ModalFrame open={open} onClose={onClose} labelledBy="lot-form-title"><form onSubmit={submit}>
    <h2 id="lot-form-title">Create inventory lot</h2>
    <label>Lot type<select value={lotType} onChange={(e) => changeType(e.target.value)}><option value="SINGLE">Single vehicle</option><option value="BULK">Bulk vehicles</option><option value="SCRAP">Scrap</option></select></label>
    <label>Storage yard<select required value={yardId} onChange={(e) => setYardId(e.target.value)}>{sites.map((s) => <option key={s.yardId} value={s.yardId}>{s.yardName} — {s.location}</option>)}</select></label>
    {items.map((item, index) => <fieldset className="seller-item-fields" key={index}><legend>{lotType === 'SCRAP' ? 'Scrap item' : `Vehicle ${index + 1}`}</legend>
      <label>Description<input required value={item.description} onChange={(e) => update(index, 'description', e.target.value)} /></label>
      <label>Photo URL (optional)<input type="url" value={item.photoUrl} onChange={(e) => update(index, 'photoUrl', e.target.value)} /></label>
      <label>Government body (optional)<select value={item.bodyId} onChange={(e) => update(index, 'bodyId', e.target.value)}><option value="">None</option>{bodies.map((b) => <option key={b.bodyId} value={b.bodyId}>{b.bodyName}</option>)}</select></label>
      {lotType === 'SCRAP' ? <><label>Material type<input required value={item.materialType} onChange={(e) => update(index, 'materialType', e.target.value)} /></label><label>Estimated weight<input required inputMode="decimal" value={item.estimatedWeight} onChange={(e) => update(index, 'estimatedWeight', e.target.value)} /></label></> : <><label>Chassis number<input required value={item.chassisNumber} onChange={(e) => update(index, 'chassisNumber', e.target.value)} /></label><label>Engine CC<input type="number" min="1" value={item.engineCc} onChange={(e) => update(index, 'engineCc', e.target.value)} /></label><label>Condition<input value={item.condition} onChange={(e) => update(index, 'condition', e.target.value)} /></label></>}
      {lotType === 'BULK' && <button type="button" className="btn btn--outline btn--sm" onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))}>Remove vehicle</button>}
    </fieldset>)}
    {lotType === 'BULK' && <button type="button" className="btn btn--outline" onClick={() => setItems((rows) => [...rows, carRow()])}>Add vehicle</button>}
    {error && <p className="seller-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={busy}>{busy ? 'Saving…' : 'Create lot'}</button></div>
  </form></ModalFrame>;
}

function buildLotItemPayload(item, lotType) {
  const base = {
    itemType: lotType === 'SCRAP' ? 'SCRAP' : 'CAR',
    description: String(item.description || '').trim(),
    photoUrl: String(item.photoUrl || '').trim() || null,
    bodyId: String(item.bodyId || '').trim() || null,
  };
  if (lotType === 'SCRAP') {
    return {
      ...base,
      materialType: String(item.materialType || '').trim(),
      estimatedWeight: String(item.estimatedWeight ?? '').trim(),
    };
  }
  const engine = String(item.engineCc ?? '').trim();
  return {
    ...base,
    chassisNumber: String(item.chassisNumber || '').trim(),
    engineCc: engine === '' ? null : Number(engine),
    condition: String(item.condition || '').trim() || null,
  };
}
