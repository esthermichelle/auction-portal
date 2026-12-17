import { formatDate } from '../../utils/format.js';

function statusBadgeClass(status) {
  if (status === 'OPEN') return 'badge badge--open';
  if (status === 'UPCOMING') return 'badge badge--upcoming';
  return 'badge badge--closed';
}

export function BrowseAuctions({
  sessions,
  loading,
  error,
  search,
  statusFilter,
  onSearchChange,
  onStatusChange,
  eligibilityBySession,
  userEligible = true,
  onRegisterRequest,
  onBidRequest,
}) {
  return (
    <section aria-label="Browse auctions">
      <div className="filter-bar">
        <input
          className="filter-input"
          type="search"
          placeholder="Search sessions by title, authority or location…"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          aria-label="Search sessions"
        />
        <select
          className="filter-select"
          value={statusFilter}
          onChange={(event) => onStatusChange(event.target.value)}
          aria-label="Filter sessions by status"
        >
          <option value="ALL">All statuses</option>
          <option value="OPEN">Open</option>
          <option value="UPCOMING">Upcoming</option>
          <option value="CLOSED">Closed</option>
        </select>
      </div>

      {loading ? (
        <div className="empty-card bidder-loading">Loading sessions…</div>
      ) : null}

      {error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : null}

      {!loading && !error && sessions.length === 0 ? (
        <div className="empty-card">No sessions match the current filters.</div>
      ) : null}

      <div className="session-list">
        {sessions.map((session) => {
          const evaluation = eligibilityBySession?.[session.sessionId];
          const registered = Boolean(session.registered);
          const eligibleToRegister = Boolean(evaluation?.eligible);
          return (
            <article key={session.sessionId} className="session-card">
              <header className="session-card__header">
                <div>
                  <h3 className="session-card__title">{session.title}</h3>
                  <p className="session-card__sub">
                    {session.authority} · {session.location}
                  </p>
                  <div className="session-card__meta">
                    <span>{formatDate(session.endsAt)}</span>
                    <span className={statusBadgeClass(session.status)}>{session.status}</span>
                    {registered ? (
                      <span className="badge badge--deposit-held">Registered</span>
                    ) : (
                      <span className="badge badge--neutral">Not registered</span>
                    )}
                  </div>
                </div>
                <div className="session-card__deposit-box">
                  <span className="deposit-label">Required refundable deposit</span>
                  <span className="deposit-amount">
                    {session.depositRequired
                      ? session.depositRequired.toLocaleString('en-US')
                      : '—'}
                  </span>
                  <span className="deposit-label">
                    Deposit status:{' '}
                    {session.depositStatus ? String(session.depositStatus) : '—'}
                  </span>
                </div>
              </header>

              <div className="lots-grid">
                {(session.items || []).map((listing) => (
                  <article key={listing.listingId} className="lot-card">
                    <div className="lot-card__top">
                      <span className="lot-tag">{listing.lotNumber}</span>
                      <span className="lot-category">{listing.category}</span>
                    </div>
                    <h4 className="lot-card__title">{listing.title}</h4>
                    <p className="lot-card__condition">{listing.condition}</p>
                    <dl className="lot-pricing">
                      <dt>Starting price</dt>
                      <dd>
                        {Number(listing.startingPrice || 0).toLocaleString('en-US')}
                      </dd>
                      <dt>Min increment</dt>
                      <dd>
                        {Number(listing.minBidIncrement || 0).toLocaleString('en-US')}
                      </dd>
                      <dt>Current highest bid</dt>
                      <dd>
                        {Number(listing.highestBid || 0).toLocaleString('en-US')}
                      </dd>
                      <dt>Bid count</dt>
                      <dd>{listing.bidCount ?? 0}</dd>
                    </dl>
                    <div className="lot-card__footer">
                      {listing.isUserHighest ? (
                        <span className="badge badge--open">You are leading</span>
                      ) : (
                        <span className="lot-bids-meta">
                          Highest bidder: {listing.highestBidderLabel || '—'}
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => onBidRequest?.(session.sessionId, listing.listingId)}
                        disabled={!userEligible}
                      >
                        Place bid
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              <div style={{ marginTop: '1rem' }}>
                {!registered ? (
                  <button
                    type="button"
                    className="btn btn--gold"
                    disabled={!eligibleToRegister}
                    onClick={() => onRegisterRequest?.(session.sessionId)}
                  >
                    Register for this session
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
