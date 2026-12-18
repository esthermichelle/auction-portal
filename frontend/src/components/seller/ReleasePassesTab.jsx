import { useEffect, useMemo, useState } from 'react';
import { formatDateTime, isSellerMockMode, loadListingReleasePass } from '../../api/seller.js';
import { formatMoney } from '../../utils/format.js';
import { ReleasePassModal, VerifyReleasePassForm } from './ReleasePassModal.jsx';

function stateForListing(passByListing, listingId) {
  const entry = passByListing[listingId];
  if (!entry) return { status: 'loading' };
  if (['loaded', 'missing', 'error', 'loading'].includes(entry.status)) return entry;
  return { status: 'loaded', pass: entry };
}

export function ReleasePassesTab({
  sessions = [],
  lots = [],
  passByListing: providedPasses,
  onReload = () => {},
  onRetryPass,
}) {
  const [fallbackPasses, setFallbackPasses] = useState({});
  const [fallbackRetryKey, setFallbackRetryKey] = useState(0);
  const [target, setTarget] = useState(null);
  const [verified, setVerified] = useState(null);
  const [printing, setPrinting] = useState(null);
  const paid = useMemo(() => sessions.flatMap((session) => session.listings
    .filter((listing) => listing.listingStatus === 'PAID')
    .map((listing) => ({ ...listing, sessionId: session.sessionId }))), [sessions]);
  const passByListing = providedPasses ?? fallbackPasses;

  useEffect(() => {
    if (providedPasses !== undefined) return undefined;
    let active = true;
    setFallbackPasses(Object.fromEntries(paid.map((listing) => [listing.listingId, { status: 'loading' }])));
    Promise.all(paid.map(async (listing) => [
      listing.listingId,
      await loadListingReleasePass(listing.listingId),
    ])).then((results) => {
      if (active) setFallbackPasses(Object.fromEntries(results));
    });
    return () => { active = false; };
  }, [paid, providedPasses, fallbackRetryKey]);

  useEffect(() => {
    if (!printing) return undefined;
    const cleanup = () => setPrinting(null);
    window.addEventListener('afterprint', cleanup, { once: true });
    const timeout = window.setTimeout(cleanup, 2500);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      window.clearTimeout(timeout);
    };
  }, [printing]);

  const states = paid.map((listing) => ({
    listing,
    state: stateForListing(passByListing, listing.listingId),
  }));
  const pending = states.filter(({ state }) => state.status === 'missing');
  const issued = states.filter(({ state }) => state.status === 'loaded');
  const failed = states.filter(({ state }) => state.status === 'error');
  const checking = states.some(({ state }) => state.status === 'loading');

  function retryListing(listingId) {
    if (onRetryPass) onRetryPass(listingId);
    else setFallbackRetryKey((key) => key + 1);
  }

  function printOne(listingId) {
    setPrinting(listingId);
    requestAnimationFrame(() => window.print());
  }

  return (
    <section className="seller-tab-content" aria-label="Release passes">
      <h2>Paid lots awaiting release pass</h2>
      {failed.length ? (
        <div className="seller-pass-lookup-errors">
          {failed.map(({ listing, state }) => (
            <p role="alert" className="seller-error" key={listing.listingId}>
              Could not verify release pass status for listing #{listing.listingId}: {state.message}
              {' '}
              <button type="button" className="btn btn--outline btn--sm" onClick={() => retryListing(listing.listingId)}>Retry</button>
            </p>
          ))}
        </div>
      ) : null}
      {checking ? <p role="status">Checking release pass records…</p> : null}
      {pending.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Listing</th><th>Lot</th><th>Winning price</th><th>Winner</th><th>Action</th></tr></thead>
            <tbody>
              {pending.map(({ listing }) => (
                <tr key={listing.listingId}>
                  <td>#{listing.listingId}</td>
                  <td>#{listing.lotId}</td>
                  <td>{formatMoney(listing.winningPrice)}</td>
                  <td>{listing.winnerBidderId}</td>
                  <td><button type="button" className="btn btn--primary btn--sm" onClick={() => setTarget(listing)}>Issue Release Pass</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {!checking && !pending.length && !failed.length ? <p className="seller-empty">No paid lots are confirmed to be awaiting a pass.</p> : null}

      <h2>Issued release passes</h2>
      {issued.length ? (
        <div className={`passes-grid ${printing ? 'is-printing-single' : ''}`}>
          {issued.map(({ listing, state }) => {
            const pass = state.pass;
            const lot = pass?.lot || lots.find((row) => row.lotId === listing.lotId);
            return (
              <article key={listing.listingId} className={`release-pass seller-pass ${printing === listing.listingId ? 'is-print-target' : ''}`}>
                <div className="release-pass__header"><strong>Government Auction Release Pass</strong><span>ISSUED</span></div>
                <dl className="detail-grid">
                  <div><dt>Pass code</dt><dd>{pass.releasePassCode}</dd></div>
                  <div><dt>Issued</dt><dd>{formatDateTime(pass.issueDate)}</dd></div>
                  <div><dt>Lot</dt><dd>#{listing.lotId} — {listing.lotType}</dd></div>
                  <div><dt>Winning price</dt><dd>{formatMoney(listing.winningPrice)}</dd></div>
                  <div><dt>Winner</dt><dd>{listing.winnerBidderId}</dd></div>
                  <div><dt>Yard</dt><dd>{lot?.storageSite?.yardName} — {lot?.storageSite?.location}</dd></div>
                </dl>
                {isSellerMockMode() ? <span className="demo-watermark">DEMO</span> : null}
                <button type="button" className="btn btn--outline no-print" onClick={() => printOne(listing.listingId)}>Print this pass</button>
              </article>
            );
          })}
        </div>
      ) : null}

      <VerifyReleasePassForm onVerified={setVerified} />
      {verified ? <article className="seller-verify-result" aria-live="polite">
        Verified: {verified.releasePassCode} — Lot #{verified.lotId} — {verified.winnerBidderId}
      </article> : null}
      <ReleasePassModal
        open={Boolean(target)}
        listing={target}
        onClose={() => setTarget(null)}
        onSaved={async () => { await onReload(); }}
      />
    </section>
  );
}
