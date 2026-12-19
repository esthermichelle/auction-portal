import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchPublicSessions } from '../api/auctions.js';
import { getErrorMessage } from '../api/client.js';
import { PaginationControls } from '../components/bidder/PaginationControls.jsx';
import { formatDate, formatMoney } from '../utils/format.js';

export function PublicAuctionsPage() {
  const [page, setPage] = useState(1);
  const [sessions, setSessions] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchPublicSessions({ page, limit: 12, signal: controller.signal })
      .then((result) => {
        setSessions(result.data);
        setPagination(result.pagination);
        setError('');
      })
      .catch((caughtError) => {
        if (caughtError?.name !== 'AbortError') {
          setError(getErrorMessage(caughtError, 'Could not load auctions.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page]);

  const visibleSessions = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return sessions;
    return sessions.filter((session) =>
      [session.sessionId, session.sessionType, session.sessionStatus]
        .some((value) => String(value ?? '').toLowerCase().includes(query)),
    );
  }, [filter, sessions]);

  return (
    <section className="portal-page" aria-labelledby="public-auctions-title">
      <header className="page-header">
        <div>
          <p className="eyebrow">Public catalog</p>
          <h1 id="public-auctions-title">Browse Auctions</h1>
          <p className="table-sub">Auction sessions and their published listings.</p>
        </div>
      </header>
      <label className="filter-label">
        Filter current page
        <input
          className="filter-input"
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Session ID, type, or status"
        />
      </label>
      <p className="table-sub">Search filters only the currently loaded server page.</p>
      {loading ? <p role="status">Loading auctions…</p> : null}
      {error ? <p className="alert alert--error" role="alert">{error}</p> : null}
      {!loading && !error && visibleSessions.length === 0 ? (
        <div className="empty-card">No auction sessions found on this page.</div>
      ) : null}
      <div className="session-list">
        {visibleSessions.map((session) => (
          <article className="session-card" key={session.sessionId}>
            <header className="session-card__header">
              <div>
                <h2 className="session-card__title">
                  <Link to={`/auctions/${session.sessionId}`}>Auction session {session.sessionId}</Link>
                </h2>
                <p className="session-card__sub">{session.sessionType}</p>
                <div className="session-card__meta">
                  <span>{session.sessionStatus}</span>
                  <span>Starts {formatDate(session.startTime)}</span>
                  <span>Ends {formatDate(session.endTime)}</span>
                </div>
              </div>
              <div className="session-card__deposit-box">
                <span className="deposit-label">Required refundable deposit</span>
                <span className="deposit-amount">{formatMoney(session.depositAmount)}</span>
              </div>
            </header>
            <div className="lots-grid">
              {(session.listings ?? []).map((listing) => (
                <article className="lot-card" key={listing.listingId}>
                  <h3>Lot {listing.lotId}</h3>
                  <p>{listing.lotType} · {listing.listingStatus}</p>
                  <p>Starting price: {formatMoney(listing.startingPrice)}</p>
                  <Link className="btn btn--outline btn--sm" to={`/listings/${listing.listingId}`}>
                    View listing
                  </Link>
                </article>
              ))}
            </div>
          </article>
        ))}
      </div>
      <PaginationControls pagination={pagination} onPageChange={setPage} label="Public auctions" />
    </section>
  );
}
