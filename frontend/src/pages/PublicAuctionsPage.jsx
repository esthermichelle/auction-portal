import { auctionLabel, LotPreview, useLotDetails } from '../components/LotPreview.jsx';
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

  const details = useLotDetails(sessions.flatMap(s => s.listings ?? []).map(l => l.listingId));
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
    const priority = { LIVE: 0, SCHEDULED: 1, SUSPENDED: 2 };
    const ordered = [...sessions].sort((a,b) => (priority[a.sessionStatus] ?? 3) - (priority[b.sessionStatus] ?? 3));
    if (!query) return ordered;
    return ordered.filter((session) =>
      [session.sessionId, session.sessionType, session.sessionStatus, auctionLabel(session.sessionType), auctionLabel(session.sessionStatus), ...(session.listings ?? []).flatMap(l => [l.lotId, auctionLabel(l.lotType), details[l.listingId]?.name, details[l.listingId]?.yard])]
        .some((value) => String(value ?? '').toLowerCase().includes(query)),
    );
  }, [filter, sessions, details]);

  return (
    <section className="portal-page" aria-labelledby="public-auctions-title">
      <header className="page-header">
        <div>

          <h1 id="public-auctions-title">Browse Auctions</h1>
          <p className="table-sub">Explore vehicles, bulk lots and scrap. Open a listing to see photos, prices and bid history.</p>
        </div>
      </header>
      <label className="filter-label">
        Search auctions on this page
        <input
          className="filter-input"
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Try Toyota, Alexandria or Live"
        />
      </label>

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
                <p className="session-card__sub">{auctionLabel(session.sessionType)}</p>
                <div className="session-card__meta">
                  <span>{auctionLabel(session.sessionStatus)}</span>
                  <span>{new Date(session.startTime) < new Date() ? 'Started' : 'Starts'} {formatDate(session.startTime)}</span>
                  <span>{new Date(session.endTime) < new Date() ? 'Ended' : 'Ends'} {formatDate(session.endTime)}</span>
                </div>
              </div>
              <div className="session-card__deposit-box">
                <span className="deposit-label">Security deposit</span>
                <span className="deposit-amount">EGP {formatMoney(session.depositAmount)}</span>
              </div>
            </header>
            <div className="lots-grid">
              {(session.listings ?? []).map((listing) => (
                <article className="lot-card" key={listing.listingId}>
                  <LotPreview listing={listing} detail={details[listing.listingId]} status={session.sessionStatus} />
                  <p>Starting price: EGP {formatMoney(listing.startingPrice)}</p>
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
