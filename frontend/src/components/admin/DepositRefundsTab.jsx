import React, { useEffect, useState } from 'react';
import { fetchSessionDeposits } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { formatDate, formatMoney } from './adminFormat.js';

export function DepositRefundsTab({ sessions, refreshTick, onRefund }) {
  const [sessionId, setSessionId] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setRows([]);
    setError('');
    if (!sessionId) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    fetchSessionDeposits(sessionId)
      .then((result) => { if (current) setRows(result); })
      .catch((err) => { if (current) setError(getErrorMessage(err, 'Could not load deposits.')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [sessionId, refreshTick]);

  return (
    <section aria-label="Deposit refunds">
      <div className="filter-bar">
        <label>Session</label>
        <select aria-label="Session" className="filter-select" value={sessionId} onChange={(event) => setSessionId(event.target.value)}>
          <option value="">Select a session</option>
          {sessions.map((session) => <option key={session.sessionId} value={session.sessionId}>Session #{session.sessionId} — {session.status}</option>)}
        </select>
      </div>
      {!sessionId ? <div className="empty-card">Select a session to view deposits.</div> : loading ? <div className="empty-card">Loading deposits…</div> : error ? <div role="alert" className="alert alert--error">{error}</div> : !rows.length ? <div className="empty-card">No registered bidders in this session.</div> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Bidder</th><th>Deposit</th><th>Reference</th><th>Registered</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.bidderId}>
                  <td>#{row.bidderId} — {row.bidder?.username ?? row.bidder?.email}</td>
                  <td>{row.payment ? formatMoney(row.payment.amount) : '—'}</td>
                  <td>{row.payment?.transactionReference ?? '—'}</td>
                  <td>{formatDate(row.registerDate)}</td>
                  <td>{row.refundStatus}</td>
                  <td>{row.refundStatus === 'ELIGIBLE' && row.payment ? <button type="button" className="btn btn--primary btn--sm" onClick={() => onRefund(row)}>Refund</button> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
