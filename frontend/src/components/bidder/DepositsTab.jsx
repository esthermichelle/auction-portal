import { formatDate, formatMoney } from '../../utils/format.js';

const STATUS_LABELS = {
  HELD: 'Held',
  ELIGIBLE: 'Eligible for refund',
  REFUNDED: 'Refunded',
  FORFEITED: 'Forfeited',
};

function statusLabel(status) {
  return STATUS_LABELS[status] || String(status || '—');
}

function statusBadgeClass(status) {
  if (status === 'ELIGIBLE') return 'badge badge--deposit-applied';
  if (status === 'HELD') return 'badge badge--deposit-held';
  if (status === 'FORFEITED') return 'badge badge--deposit-forfeited';
  if (status === 'REFUNDED') return 'badge badge--deposit-refunded';
  return 'badge badge--neutral';
}

export function DepositsTab({ deposits, loading, error }) {
  if (loading) {
    return <div className="empty-card bidder-loading">Loading deposits…</div>;
  }
  if (error) {
    return (
      <div className="alert alert--error" role="alert">
        {error}
      </div>
    );
  }
  if (!deposits || deposits.length === 0) {
    return <div className="empty-card">No deposits.</div>;
  }
  return (
    <div>
      <div className="deposit-summary-row">
        <div className="deposit-stat">
          <span>Held deposits</span>
          <strong>{deposits.filter((d) => d.status === 'HELD').length}</strong>
        </div>
        <div className="deposit-stat">
          <span>Eligible for refund</span>
          <strong>{deposits.filter((d) => d.status === 'ELIGIBLE').length}</strong>
        </div>
        <div className="deposit-stat">
          <span>Refunded deposits</span>
          <strong>{deposits.filter((d) => d.status === 'REFUNDED').length}</strong>
        </div>
        <div className="deposit-stat">
          <span>Forfeited deposits</span>
          <strong>{deposits.filter((d) => d.status === 'FORFEITED').length}</strong>
        </div>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Deposit ID</th>
              <th>Session</th>
              <th>Reference</th>
              <th className="num">Amount</th>
              <th>Status</th>
              <th>Last updated</th>
            </tr>
          </thead>
          <tbody>
            {deposits.map((deposit) => (
              <tr key={deposit.depositId}>
                <td>{deposit.depositId}</td>
                <td>{deposit.sessionId}</td>
                <td>{deposit.reference}</td>
                <td className="num">{formatMoney(deposit.amount)}</td>
                <td>
                  <span className={statusBadgeClass(deposit.status)}>
                    {statusLabel(deposit.status)}
                  </span>
                </td>
                <td>{formatDate(deposit.lastUpdated)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
