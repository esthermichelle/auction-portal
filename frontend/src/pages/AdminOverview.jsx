import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminUsersPage } from '../api/admin.js';
import { fetchAdminManagedSessions } from '../api/adminSessions.js';
import { auctionLabel } from '../components/LotPreview.jsx';
import { getErrorMessage } from '../api/client.js';

async function allPages(fetchPage, signal) {
  const rows = [];
  for (let page = 1; ; page++) {
    const result = await fetchPage({ page, limit: 50, signal });
    rows.push(...result.data);
    if (!result.pagination?.hasNextPage || signal.aborted) return rows;
  }
}

const views = [
  ['ALL', 'Sessions'],
  ['PENDING_APPROVAL', 'Escalated Approvals'],
  ['DEFAULTED', 'Overdue Defaults'],
];

const price = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EGP' });

function ListingReview({ sessions, sellers, filter }) {
  const pending = filter === 'PENDING_APPROVAL';
  const rows = sessions.flatMap(session => session.listings
    .filter(listing => listing.listingStatus === filter)
    .map(listing => ({ session, listing })));
  if (pending) rows.sort((a, b) =>
    (Date.parse(a.listing.winDate) || Infinity) - (Date.parse(b.listing.winDate) || Infinity));
  return <section aria-label="Listing review">
    {!rows.length ? <p className="empty-card">{pending ? 'No pending winner approvals.' : 'No recorded defaults.'}</p> :
      <div className="table-wrap"><table>
        <thead><tr><th>Session</th><th>Lot</th><th>Seller</th><th>Winning bid</th>
          {pending && <th>Won on</th>}<th>Review status</th><th>Action</th></tr></thead>
        <tbody>{rows.map(({ session, listing }) => {
          const won = Date.parse(listing.winDate);
          const reviewDue = Number.isFinite(won) && Date.now() - won >= 48 * 60 * 60 * 1000;
          return <tr key={listing.listingId ?? session.sessionId + '-' + listing.lotId}>
            <td>#{session.sessionId}</td><td>Lot {listing.lotId}</td>
            <td>{session.sellerName || sellers[session.sellerId] || ('Seller #' + session.sellerId)}</td>
            <td>{listing.winningPrice == null ? '—' : price.format(listing.winningPrice)}</td>
            {pending && <td>{Number.isFinite(won) ? new Date(won).toLocaleString('en-GB') : '—'}</td>}
            <td>{!pending ? 'Defaulted' : reviewDue ? <strong>Pending for 48+ hours</strong> : 'Awaiting seller'}</td>
            <td><Link className="btn btn--outline btn--sm" to={'/admin/sessions/' + session.sessionId}>Manage session</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
  </section>;
}

export default function AdminOverview() {
  const [sessions, setSessions] = useState(null);
  const [sellers, setSellers] = useState({});
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState('ALL');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError('');
    setSessions(null);
    allPages(fetchAdminManagedSessions, signal)
      .then(rows => { if (!signal.aborted) setSessions(rows); })
      .catch(e => { if (!signal.aborted) setError(getErrorMessage(e, 'Could not load sessions.')); });
    allPages(({ page, limit }) => fetchAdminUsersPage({ page, limit, userRole: 'SELLER' }, { signal }), signal)
      .then(rows => {
        if (!signal.aborted) setSellers(Object.fromEntries(rows.map(u =>
          [u.userId, [u.fname, u.lname].filter(Boolean).join(' ') || u.username])));
      })
      .catch(() => { if (!signal.aborted) setSellers({}); });
    return () => controller.abort();
  }, [version]);

  const groups = [
    ['ALL', 'All sessions'], ['LIVE', 'Live sessions'],
    ['PENDING_APPROVAL', 'Awaiting seller approval'], ['DEFAULTED', 'Defaulted listings']
  ];
  function matches(s, key) {
    return key === 'ALL' || (key === 'LIVE' ? s.status === key :
      s.listings.some(l => l.listingStatus === key));
  }
  const visible = (sessions ?? []).filter(s => matches(s, filter));
  return <div className="bidder-dashboard admin-dashboard admin-overview">
    <section className="bidder-hero">
      <div className="admin-reference-heading">
        <h1 className="bidder-hero__title">Admin Dashboard</h1>
        <button className="btn btn--outline" onClick={() => setVersion(v => v + 1)}>Refresh</button>
      </div>
      <p>Open a session to manage listings, review bids or refund eligible deposits.</p>
      <div className="bidder-kpi-grid">
        {groups.map(([key,label]) => {
          const count = key === 'ALL' || key === 'LIVE'
            ? sessions?.filter(s => matches(s,key)).length
            : sessions?.flatMap(s => s.listings).filter(l => l.listingStatus === key).length;
          return <button key={key} className="bidder-kpi" aria-pressed={filter === key} onClick={() => setFilter(key)}>
            <span className="bidder-kpi__label">{label}</span>
            <span className="bidder-kpi__value">{count ?? '—'}</span>
          </button>;
        })}
      </div>
    </section>
    <nav className="bidder-tabs" aria-label="Dashboard views">
      {views.map(([key, name]) => {
        const active = filter === key || (key === 'ALL' && filter === 'LIVE');
        return <button key={key} type="button" aria-pressed={active}
          className={'bidder-tab' + (active ? ' is-active' : '')}
          onClick={() => setFilter(key)}>{name}</button>;
      })}
    </nav>
    {error && <p role="alert" className="alert alert--error">{error}</p>}
    {!sessions && !error && <p role="status">Loading sessions…</p>}
    {sessions && !['ALL','LIVE'].includes(filter) &&
      <ListingReview sessions={visible} sellers={sellers} filter={filter} />}
    {sessions && ['ALL','LIVE'].includes(filter) && <section>
      <h2>{groups.find(([key]) => key === filter)[1]}</h2>
      {visible.length === 0 ? <p>No matching sessions.</p> :
      <div className="table-wrap"><table>
        <thead><tr><th>Session</th><th>Seller</th><th>Status</th><th>Listings</th><th>End date</th><th>Action</th></tr></thead>
        <tbody>{visible.map(s => <tr key={s.sessionId}>
          <td>{auctionLabel(s.sessionType)} #{s.sessionId}</td>
          <td>{s.sellerName || sellers[s.sellerId] || ('Seller #' + s.sellerId)}</td>
          <td>{auctionLabel(s.status)}</td>
          <td>{s.listings
            .map(l => 'Lot ' + l.lotId).join(', ') || '—'}</td>
          <td>{s.endTime ? new Date(s.endTime).toLocaleString('en-GB') : '—'}</td>
          <td><Link className="btn btn--outline btn--sm" to={'/admin/sessions/' + s.sessionId}>Manage session</Link></td>
        </tr>)}</tbody>
      </table></div>}
    </section>}
  </div>;
}
