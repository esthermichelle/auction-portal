import { LotPhoto } from '../components/LotPreview.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchListingBidHistory, fetchPublicListingById, shouldPollPublicListing } from '../api/auctions.js';
import { getErrorMessage } from '../api/client.js';
import { evaluateBidderEligibility, fetchSessionParticipation, isSelfOutbidConfirmationError, placeBid } from '../api/bidder.js';
import { BidModal } from '../components/bidder/BidModal.jsx';
import { PaginationControls } from '../components/bidder/PaginationControls.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { usePolling } from '../hooks/usePolling.js';
import { formatMoney } from '../utils/format.js';

function formatEGP(value) {
  return value == null || value === "" ? "—" : `EGP ${formatMoney(value)}`;
}

function listingLabel(listing) {
  return listing?.lot?.items?.find(item => item.description)?.description || `Lot ${listing?.lot?.lotId ?? listing?.lotId ?? ''}`;
}

function lotSpecifications(lot) {
  const items = lot?.items ?? [];
  const fields = [];
  for (const item of items) {
    fields.push({ label: item.itemType === 'CAR' ? 'Vehicle description' : 'Item description', value: item.description });
    if (item.chassisNumber) fields.push({ label: 'Chassis number', value: item.chassisNumber });
    if (item.engineCc != null) fields.push({ label: 'Engine capacity', value: `${item.engineCc} cc` });
    if (item.condition) fields.push({ label: 'Condition', value: item.condition });
    if (item.materialType) fields.push({ label: 'Material', value: item.materialType });
    if (item.estimatedWeight != null) fields.push({ label: 'Estimated weight', value: `${item.estimatedWeight} kg` });
  }
  return { items, fields };
}

export function ListingDetailPage() {
  const { listingId } = useParams();
  const { user } = useAuth();
  const [listing, setListing] = useState(null);
  const [bids, setBids] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [registrationError, setRegistrationError] = useState('');
  const [participation, setParticipation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bidOpen, setBidOpen] = useState(false);
  const [bidError, setBidError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmSelfOutbid, setConfirmSelfOutbid] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const loadListingAndBids = useCallback(async ({ signal, pageNumber = page } = {}) => {
    const [nextListing, nextBids] = await Promise.all([
      fetchPublicListingById(listingId, { signal }),
      fetchListingBidHistory(listingId, { page: pageNumber, limit: 20, signal }),
    ]);
    if (signal?.aborted) return;
    setListing(nextListing);
    setBids(nextBids.data);
    setSummary(nextBids.summary);
    setPagination(nextBids.pagination);
    setError('');
  }, [listingId, page]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    loadListingAndBids({ signal: controller.signal })
      .catch((caughtError) => {
        if (caughtError?.name !== 'AbortError') setError(getErrorMessage(caughtError, 'Could not load this listing.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loadListingAndBids, refreshVersion]);

  useEffect(() => {
    setRegistrationError('');
    setParticipation(null);
    if (user?.userRole !== 'BIDDER' || !listing?.sessionId) {
      setParticipation(null);
      return undefined;
    }
    const controller = new AbortController();
    fetchSessionParticipation(listing.sessionId, { signal: controller.signal })
      .then(setParticipation)
      .catch((caughtError) => {
        if (controller.signal.aborted) return;
        setParticipation(null);
        if (caughtError?.status !== 404) setRegistrationError(getErrorMessage(caughtError, 'Could not check registration.'));
      });
    return () => controller.abort();
  }, [listing?.sessionId, user?.userId, user?.userRole]);

  const pollingEnabled = Boolean(listing && shouldPollPublicListing(listing.session, listing));
  const pollForBids = useCallback(async ({ signal }) => {
    await loadListingAndBids({ signal });
  }, [loadListingAndBids]);
  usePolling(pollForBids, { enabled: pollingEnabled, intervalMs: 10000 });

  const evaluation = useMemo(
    () => user?.userRole === 'BIDDER' ? evaluateBidderEligibility(user, listing?.session) : { eligible: false },
    [listing?.session, user],
  );
  const paymentStatus = String(participation?.paymentStatus ?? participation?.payment?.paymentStatus ?? '').toUpperCase();
  const refundStatus = String(participation?.refundStatus ?? participation?.registration?.refundStatus ?? '').toUpperCase();
  const mayBid = Boolean(
    user?.userRole === 'BIDDER' &&
    user?.accountStatus === 'ACTIVE' &&
    evaluation.eligible &&
    participation &&
    refundStatus === 'HELD' &&
    paymentStatus === 'PAID' &&
    listing?.session?.sessionStatus === 'LIVE' &&
    listing?.listingStatus === 'LIVE' &&
    (listing?.session?.sessionType !== 'BULK_AND_SCRAP' || user?.bidderType === 'DEALER'),
  );

  async function handleBid(amount, options = {}) {
    setSubmitting(true);
    setBidError('');
    try {
      await placeBid(listing.sessionId, listingId, amount, user, options);
      setBidOpen(false);
      setConfirmSelfOutbid(false);
      setPage(1);
      setRefreshVersion((version) => version + 1);
    } catch (caughtError) {
      if (isSelfOutbidConfirmationError(caughtError)) {
        setConfirmSelfOutbid(true);
        setBidError('Confirm that you want to raise your own highest bid.');
      } else {
        setBidError(getErrorMessage(caughtError, 'Could not place this bid.'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p role="status">Loading listing…</p>;
  if (error) return <p className="alert alert--error" role="alert">{error}</p>;
  if (!listing) return null;

  const items = listing.lot?.items ?? [];
  const lot = listing.lot ?? {};
  const currentListing = {
    ...listing,
    title: listingLabel(listing),
    highestBid: summary?.highestBidAmount ?? listing.bidSummary?.highestBidAmount ?? 0,
    bidCount: summary?.bidCount ?? listing.bidSummary?.bidCount ?? 0,
  };

  return (
    <section className="portal-page" aria-labelledby="listing-detail-title">
      <p><Link to={`/auctions/${listing.sessionId}`}>Back to auction session</Link></p>
      <p className="eyebrow">{listing.listingStatus}</p>
      <h1 id="listing-detail-title">{listingLabel(listing)}</h1>
      <p>Lot {listing.lotId} · Session status: {listing.session?.sessionStatus}</p>
      <dl className="detail-grid">
        <div><dt>Lot type</dt><dd>{lot.lotType ?? '—'}</dd></div>
        <div><dt>Starting price</dt><dd>{formatEGP(listing.startingPrice)}</dd></div>
        <div><dt>Minimum increment</dt><dd>{formatEGP(listing.minBidIncrement)}</dd></div>
        <div><dt>Storage yard</dt><dd>{lot.storageSite ? `${lot.storageSite.yardName} — ${lot.storageSite.location}` : 'Not provided'}</dd></div>
        <div><dt>Government body</dt><dd>{items.find((item) => item.governmentBody)?.governmentBody?.bodyName ?? 'Not provided'}</dd></div>
      </dl>
      <h2>Lot specifications ({items.length} items)</h2>
      {items.length ? (
        <div className="lots-grid">
          {items.map((item, index) => (
            <article className="lot-card" key={item.itemId ?? index}>
              <small>Item {index + 1}</small>
              <LotPhoto src={item.photoUrl} title={item.description} />
              <h3>{item.description || `Item ${index + 1}`}</h3>
              <dl className="detail-grid">
                {lotSpecifications({ items: [item] }).fields.map((field, i) => (
                  <div key={i}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      ) : <p className="empty-card">No item specifications are available.</p>}
{registrationError && <p role="alert">{registrationError}</p>}
      <section className="empty-card" aria-label="Bid summary">
        <h2>Bid summary</h2>
        <p>Current highest amount: {Number(currentListing.bidCount) === 0 ? "No bids yet" : formatEGP(currentListing.highestBid)}</p>
        {pollingEnabled && <p>Minimum next bid: {formatEGP(summary?.minimumNextBid ?? listing.bidSummary?.minimumNextBid ?? listing.startingPrice)}</p>}
        <p>Bid count: {currentListing.bidCount}</p>
        {user?.userRole === 'BIDDER' ? (
          <>
            <button type="button" className="btn btn--primary" disabled={!mayBid} onClick={() => { setBidError(''); setBidOpen(true); }}>
              Place bid
            </button>
            {!mayBid ? <p className="table-sub">Bidding requires an active verified bidder, a paid held deposit, and a live session and listing.</p> : null}
          </>
        ) : null}
        <button type="button" className="btn btn--outline" onClick={() => setRefreshVersion((version) => version + 1)}>
          Refresh bids
        </button>
        {pollingEnabled ? <p className="table-sub">This live listing refreshes periodically while this page is visible.</p> : null}
      </section>
      <h2>Bid history</h2>
      {bids.length === 0 ? <p className="empty-card">No bids have been placed.</p> : null}
      <ol className="data-list" aria-label="Anonymized bid history">
        {bids.map((bid, index) => (
          <li key={`${page}-${index}`}>
            <span>Bid {((page - 1) * (pagination?.limit ?? 20)) + index + 1}</span>
            <span>{formatEGP(bid.bidAmount)}</span>
            <time dateTime={bid.bidTimestamp}>{new Date(bid.bidTimestamp).toLocaleString('en-GB')}</time>
          </li>
        ))}
      </ol>
      <PaginationControls pagination={pagination} onPageChange={setPage} label="Bid history" />
      <BidModal
        open={bidOpen}
        onClose={() => setBidOpen(false)}
        listing={currentListing}
        onSubmit={handleBid}
        submitting={submitting}
        error={bidError}
        requireSelfOutbidConfirm={confirmSelfOutbid}
      />
    </section>
  );
}

