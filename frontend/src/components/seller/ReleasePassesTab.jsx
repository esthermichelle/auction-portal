import { useEffect, useState } from 'react';
import { fetchListingReleasePass, formatDateTime, isSellerMockMode } from '../../api/seller.js';
import { formatMoney } from '../../utils/format.js';
import { ReleasePassModal, VerifyReleasePassForm } from './ReleasePassModal.jsx';

export function ReleasePassesTab({ sessions = [], lots = [], passByListing: providedPasses, passError = '', onReload = () => {} }) {
  const [fallbackPasses, setFallbackPasses] = useState({});
  const [target, setTarget] = useState(null);
  const [verified, setVerified] = useState(undefined);
  const [printing, setPrinting] = useState(null);
  const [error, setError] = useState('');
  const paid = sessions.flatMap((session) => session.listings
    .filter((listing) => listing.listingStatus === 'PAID')
    .map((listing) => ({ ...listing, sessionId: session.sessionId })));
  const passByListing = providedPasses ?? fallbackPasses;

  useEffect(() => {
    if (providedPasses !== undefined) return undefined;
    let active = true;
    setError('');
    Promise.allSettled(paid.map(async (listing) => [
      listing.listingId,
      await fetchListingReleasePass(listing.listingId),
    ])).then((results) => {
      if (!active) return;
      const successful = results.filter((result) => result.status === 'fulfilled');
      setFallbackPasses(Object.fromEntries(successful.map((result) => result.value)));
      if (successful.length !== results.length) setError('Some release pass records could not be checked.');
    });
    return () => { active = false; };
  }, [sessions, providedPasses]);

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

  const pending = paid.filter((listing) => !passByListing[listing.listingId]);
  const issued = paid.filter((listing) => passByListing[listing.listingId]);
  const printOne = (listingId) => {
    setPrinting(listingId);
    requestAnimationFrame(() => window.print());
  };

  return (
    <section className="seller-tab-content" aria-label="Release passes">
      <h2>Paid lots awaiting release pass</h2>
      {(passError || error) && <p role="alert" className="seller-error">{passError || error} <button className="btn btn--outline btn--sm" onClick={() => onReload()}>Retry</button></p>}
      {pending.length ? (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Listing</th><th>Lot</th><th>Winning price</th><th>Winner</th><th>Action</th></tr></thead>
          <tbody>{pending.map((listing) => <tr key={listing.listingId}>
            <td>#{listing.listingId}</td><td>#{listing.lotId}</td>
            <td>{formatMoney(listing.winningPrice)}</td><td>{listing.winnerBidderId}</td>
            <td><button className="btn btn--primary btn--sm" onClick={() => setTarget(listing)}>Issue Release Pass</button></td>
          </tr>)}</tbody>
        </table></div>
      ) : <p className="seller-empty">No paid lots are awaiting a pass.</p>}

      <h2>Issued release passes</h2>
      <div className={`passes-grid ${printing ? 'is-printing-single' : ''}`}>
        {issued.map((listing) => {
          const pass = passByListing[listing.listingId];
          const lot = pass?.lot || lots.find((row) => row.lotId === listing.lotId);
          return (
            <article key={listing.listingId}
              className={`release-pass seller-pass ${printing === listing.listingId ? 'is-print-target' : ''}`}>
              <div className="release-pass__header"><strong>Government Auction Release Pass</strong><span>ISSUED</span></div>
              <dl className="detail-grid">
                <div><dt>Pass code</dt><dd>{pass.releasePassCode}</dd></div>
                <div><dt>Issued</dt><dd>{formatDateTime(pass.issueDate)}</dd></div>
                <div><dt>Lot</dt><dd>#{listing.lotId} · {listing.lotType}</dd></div>
                <div><dt>Winning price</dt><dd>{formatMoney(listing.winningPrice)}</dd></div>
                <div><dt>Winner</dt><dd>{listing.winnerBidderId}</dd></div>
                <div><dt>Yard</dt><dd>{lot?.storageSite?.yardName} · {lot?.storageSite?.location}</dd></div>
              </dl>
              {isSellerMockMode() && <span className="demo-watermark">DEMO</span>}
              <button className="btn btn--outline no-print" onClick={() => printOne(listing.listingId)}>Print this pass</button>
            </article>
          );
        })}
      </div>
      <VerifyReleasePassForm onVerified={setVerified} />
      {verified !== undefined && <article className={verified ? 'seller-verify-result' : 'seller-error'} aria-live="polite">
        {verified ? <>Verified: {verified.releasePassCode} · Lot #{verified.lotId} · {verified.winnerBidderId}</> : 'No matching release pass was found.'}
      </article>}
      <ReleasePassModal open={Boolean(target)} listing={target} onClose={() => setTarget(null)}
        onSaved={async () => { await onReload(); }} />
    </section>
  );
}
