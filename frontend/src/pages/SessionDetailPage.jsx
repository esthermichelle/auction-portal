import { LotPreview, useLotDetails } from '../components/LotPreview.jsx';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchPublicSessionById } from '../api/auctions.js';
import { getErrorMessage } from '../api/client.js';
import { fetchSessionParticipation, getRegistrationEligibility, isDealerTaxCardExpired, registerForSession } from '../api/bidder.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney } from '../utils/format.js';

function formatAuctionDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Cairo"
  }) + " (Cairo time)";
}

export function SessionDetailPage() {
  const { sessionId } = useParams();
  const { user } = useAuth();
  const [session, setSession] = useState(null);
  const [participation, setParticipation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [participationError, setParticipationError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const details = useLotDetails((session?.listings ?? []).map(l => l.listingId));
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchPublicSessionById(sessionId, { signal: controller.signal })
      .then((result) => {
        setSession(result);
        setError('');
      })
      .catch((caughtError) => {
        if (caughtError?.name !== 'AbortError') setError(getErrorMessage(caughtError, 'Could not load this session.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [sessionId]);

  useEffect(() => {
    if (user?.userRole !== 'BIDDER' || !sessionId) {
      setParticipation(null);
      setParticipationError('');
      return undefined;
    }
    const controller = new AbortController();
    fetchSessionParticipation(sessionId, { signal: controller.signal })
      .then((result) => {
        setParticipation(result);
        setParticipationError('');
      })
      .catch((caughtError) => {
        if (controller.signal.aborted || caughtError?.name === 'AbortError') return;
        if (caughtError?.status === 404) {
          setParticipation(null);
          setParticipationError('');
        } else {
          setParticipationError(getErrorMessage(caughtError, 'Could not check registration status.'));
        }
      });
    return () => controller.abort();
  }, [sessionId, user?.userId, user?.userRole]);

  const eligibility = useMemo(
    () => session && user?.userRole === 'BIDDER'
      ? getRegistrationEligibility(session, user, participation)
      : { allowed: false, reason: 'Sign in with an eligible bidder account to register.' },
    [session, user, participation],
  );
  const compatibleBidderType = session?.sessionType !== 'BULK_AND_SCRAP' || user?.bidderType === 'DEALER';

  async function handleRegister() {
    setSubmitting(true);
    setActionError('');
    try {
      const result = await registerForSession(sessionId, user);
      setParticipation(result);
      setNotice('Registration recorded. Simulated payment (ledger only — no real bank/card transfer).');
    } catch (caughtError) {
      setActionError(getErrorMessage(caughtError, 'Could not register for this session.'));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p role="status">Loading session…</p>;
  if (error) return <p className="alert alert--error" role="alert">{error}</p>;
  if (!session) return null;

  const registration = participation?.registration ?? participation;
  const registered = Boolean(registration?.sessionId);
  const paid = String(participation?.paymentStatus ?? participation?.payment?.paymentStatus ?? '').toUpperCase() === 'PAID';
  const canRegister = eligibility.allowed && compatibleBidderType && !registered && !isDealerTaxCardExpired(user);

  return (
    <section className="portal-page" aria-labelledby="session-detail-title">
      <p><Link to="/auctions">Browse Auctions</Link></p>
      <p className="eyebrow">{session.sessionType}</p>
      <h1 id="session-detail-title">Auction session {session.sessionId}</h1>
      <dl className="detail-grid">
        <div><dt>Status</dt><dd>{session.sessionStatus}</dd></div>
        <div><dt>Starts</dt><dd>{formatAuctionDate(session.startTime)}</dd></div>
        <div><dt>Ends</dt><dd>{formatAuctionDate(session.endTime)}</dd></div>
        <div><dt>Required refundable deposit</dt><dd>EGP {formatMoney(session.depositAmount)}</dd></div>
      </dl>
      {participationError ? <p className="alert alert--error" role="alert">{participationError}</p> : null}
      {user?.userRole === 'BIDDER' ? (
        <section className="empty-card" aria-label="Registration status">
          <h2>Your registration</h2>
          {registered ? <p>Registered · deposit status {registration.refundStatus ?? 'HELD'} · payment {participation.paymentStatus ?? participation.payment?.paymentStatus ?? 'status unavailable'}{paid ? '' : ' (payment pending)'}</p> : <p>Not registered.</p>}
          {notice ? <p className="alert alert--success" role="status">{notice}</p> : null}
          {actionError ? <p className="alert alert--error" role="alert">{actionError}</p> : null}
          {!registered ? (
            <>
              <p>{!compatibleBidderType ? 'Only verified Dealer bidders can register for bulk and scrap sessions.' : eligibility.reason || 'Registration is currently available.'}</p>
              <p>Registration creates a simulated deposit payment in the ledger only; no real bank/card transfer occurs.</p>
              <button type="button" className="btn btn--primary" disabled={!canRegister || submitting} onClick={handleRegister}>
                {submitting ? 'Registering…' : 'Register with simulated deposit'}
              </button>
            </>
          ) : null}
        </section>
      ) : null}
      <h2>Listings</h2>
      {(session.listings ?? []).length === 0 ? <p className="empty-card">No public listings are available.</p> : null}
      <div className="lots-grid">
        {(session.listings ?? []).map((listing) => (
          <article className="lot-card" key={listing.listingId}>
            <LotPreview listing={listing} detail={details[listing.listingId]} status={session.sessionStatus} />
            <p>Starting price: EGP {formatMoney(listing.startingPrice)}</p>
            <Link className="btn btn--outline" to={`/listings/${listing.listingId}`}>View listing and bid history</Link>
          </article>
        ))}
      </div>
    </section>
  );
}

