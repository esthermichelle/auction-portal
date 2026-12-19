import { useState } from 'react';
import { formatDate, formatMoney } from '../../utils/format.js';

function ListingPhoto({ photoUrl, title }) {
  const [failed, setFailed] = useState(false);

  if (!photoUrl || failed) {
    return null;
  }

  try {
    const url = new URL(photoUrl);

    const placeholderHosts = [
      'placehold.co',
      'placehold.it',
      'placeholder.com',
      'via.placeholder.com',
      'dummyimage.com',
      'placeholders.dev',
    ];

    if (
      placeholderHosts.includes(url.hostname) ||
      !['http:', 'https:'].includes(url.protocol)
    ) {
      return null;
    }
  } catch {
    return null;
  }

  return (
    <img
      className="lot-card__photo"
      src={photoUrl}
      alt={title}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function statusIndicatorClass(status) {
  if (status === 'OPEN') return 'status-indicator status-indicator--open';
  if (status === 'UPCOMING') return 'status-indicator status-indicator--upcoming';
  return 'status-indicator';
}

function getRegisterDisabledReason(evaluation, session) {
  const failed = (evaluation?.checks || []).find((check) => !check.passed);
  if (failed) return failed.reason;
  if (session.status === 'CLOSED') {
    return 'This session is closed for registration.';
  }
  return 'You are not eligible to register for this session.';
}

function getBidDisabledReason({
  evaluation,
  userEligible,
  registered,
  session,
}) {
  if (!userEligible || (evaluation && !evaluation.eligible)) {
    const failed = (evaluation?.checks || []).find((check) => !check.passed);
    return failed?.reason || 'Your account is not eligible to bid in this session.';
  }
  if (!registered) {
    return 'Register for this session before placing a bid.';
  }
  if (session.status === 'UPCOMING') {
    return 'Bidding opens when this session goes live.';
  }
  if (session.status !== 'OPEN') {
    return 'This session is not accepting bids.';
  }
  return '';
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
          placeholder="Search sessions"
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
          const eligibleForSession = evaluation
            ? Boolean(evaluation.eligible)
            : Boolean(userEligible);
          const canBid =
            eligibleForSession &&
            userEligible &&
            registered &&
            session.status === 'OPEN';
          const bidDisabledReason = canBid
            ? ''
            : getBidDisabledReason({
                evaluation,
                userEligible,
                registered,
                session,
              });
          const registerDisabledReason =
            registered || eligibleToRegister
              ? ''
              : getRegisterDisabledReason(evaluation, session);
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
                    <span className={statusIndicatorClass(session.status)}>{session.status}</span>
                    {registered ? (
                      <span className="status-indicator status-indicator--registered">Registered</span>
                    ) : (
                      <span className="status-indicator">Not registered</span>
                    )}
                  </div>
                </div>
                <div className="session-card__deposit-box">
                  <span className="deposit-label">Required refundable deposit</span>
                  <span className="deposit-amount">
                    {session.depositRequired != null
                      ? formatMoney(session.depositRequired)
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
                    <ListingPhoto key={listing.photoUrl} photoUrl={listing.photoUrl} title={listing.title}/>
                    <h4 className="lot-card__title">{listing.title}</h4>
                    {listing.storageSiteName && (<p className="lot-card__location">{listing.storageSiteName}</p>)}

                    {listing.itemCount > 1 && (
                      <p className="lot-card__location">{listing.itemCount} items in this lot</p>
                    )}

                    <p className="lot-card__condition">{listing.condition}</p>
                    <dl className="lot-pricing">
                      <div className="lot-pricing__item lot-pricing__item--lead">
                        <dt>Current highest bid</dt>
                        <dd>
                          {formatMoney(listing.highestBid)}
                        </dd>
                      </div>
                      <div className="lot-pricing__item">
                        <dt>Starting price</dt>
                        <dd>
                          {formatMoney(listing.startingPrice)}
                        </dd>
                      </div>
                      <div className="lot-pricing__item">
                        <dt>Min increment</dt>
                        <dd>
                          {formatMoney(listing.minBidIncrement)}
                        </dd>
                      </div>
                      <div className="lot-pricing__item">
                        <dt>Bid count</dt>
                        <dd>{listing.bidCount ?? 0}</dd>
                      </div>
                    </dl>
                    <div className="lot-card__footer">
                      {listing.isUserHighest ? (
                        <span className="status-indicator status-indicator--open">You are leading</span>
                      ) : (
                        <span className="lot-bids-meta">
                          Highest bidder: {listing.highestBidderLabel || '—'}
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => onBidRequest?.(session.sessionId, listing.listingId)}
                        disabled={!canBid}
                        title={bidDisabledReason || undefined}
                      >
                        Place bid
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              <div className="session-register-row">
                {!registered ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--gold"
                      disabled={!eligibleToRegister}
                      onClick={() => onRegisterRequest?.(session.sessionId)}
                      title={registerDisabledReason || undefined}
                    >
                      Register for this session
                    </button>
                    {!eligibleToRegister ? (
                      <p className="session-register-hint">{registerDisabledReason}</p>
                    ) : null}
                  </>
                ) : session.status !== 'OPEN' ? (
                  <p className="session-register-hint">{bidDisabledReason}</p>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
