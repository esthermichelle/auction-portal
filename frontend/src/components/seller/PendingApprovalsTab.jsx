import { useState } from 'react';
import { formatMoney } from '../../utils/format.js';
import { formatDateTime } from '../../api/seller.js';
import { WinnerDecisionModal } from './WinnerDecisionModal.jsx';

export function PendingApprovalsTab({ sessions = [], lots = [], onReload = () => {} }) {
  const [target, setTarget] = useState(null); const [decision, setDecision] = useState('approve');
  const pending = sessions.filter((s) => s.sessionStatus === 'CLOSED').flatMap((s) => s.listings.filter((l) => l.listingStatus === 'PENDING_APPROVAL' && l.approvalStatus === 'PENDING').map((l) => ({ ...l, sessionId: s.sessionId, sessionType: s.sessionType })));
  return <section className="seller-tab-content" aria-label="Pending winner approvals"><h2>Winner decisions awaiting review</h2>{pending.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Listing / lot</th><th>Lot summary</th><th>Starting price</th><th>Winning price</th><th>Win date</th><th>Winner</th><th>Decision</th></tr></thead><tbody>{pending.map((l) => { const lot = lots.find((x) => x.lotId === l.lotId); return <tr key={l.listingId}><td>#{l.listingId} / #{l.lotId}</td><td>{lot?.items?.map((i) => i.description).join(', ') || l.lotType}</td><td>{formatMoney(l.startingPrice)}</td><td>{formatMoney(l.winningPrice)}</td><td>{formatDateTime(l.winDate)}</td><td>{l.winnerBidderId}</td><td><button type="button" className="btn btn--primary btn--sm" onClick={() => { setTarget(l); setDecision('approve'); }}>Approve Winner</button> <button type="button" className="btn btn--outline btn--sm" onClick={() => { setTarget(l); setDecision('reject'); }}>Reject Winner</button></td></tr>; })}</tbody></table></div> : <p className="seller-empty">No winners are waiting for approval.</p>}<WinnerDecisionModal open={Boolean(target)} listing={target} decision={decision} onClose={() => setTarget(null)} onSaved={onReload} /></section>;
}
