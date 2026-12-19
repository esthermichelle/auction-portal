import { formatDateTime } from '../../api/seller.js';
import { formatMoney } from '../../utils/format.js';

export function sessionTypeName(type) {
  return type === 'SINGLE_VEHICLES' ? 'Single vehicles' : type === 'BULK_AND_SCRAP' ? 'Bulk and scrap' : '—';
}

export function lotName(lot) {
  const items = lot.items || [];
  const names = items.map(item => lot.lotType === 'SCRAP'
    ? item.materialType || item.description : item.description).filter(Boolean);
  return names.join(' + ') || (lot.lotType === 'SCRAP' ? 'Scrap' : 'Vehicle lot');
}

export function SessionSummary({ session }) {
  return (
    <dl className="seller-session-summary">
      <div><dt>Auction type</dt><dd>{sessionTypeName(session.sessionType)}</dd></div>
      <div><dt>Security deposit</dt><dd>{session.depositAmount == null ? '—' : 'EGP ' + formatMoney(session.depositAmount)}</dd></div>
      <div><dt>Starts</dt><dd>{formatDateTime(session.startTime)}</dd></div>
      <div><dt>Ends</dt><dd>{formatDateTime(session.endTime)}</dd></div>
    </dl>
  );
}
