import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

function usable(url) {
  return typeof url === 'string' && /^(https?:\/\/|\/[^/])/i.test(url) &&
    !/^https?:\/\/(?:www\.)?(?:placehold\.co|via\.placeholder\.com|dummyimage\.com)(?:\/|$)/i.test(url);
}

export function LotPhoto({ src, title }) {
  const [failed, setFailed] = useState(null);
  if (!usable(src) || src === failed) return null;
  return <img className="asset-photo" src={src} alt={title || 'Lot photo'} loading="lazy"
    referrerPolicy="no-referrer" onError={() => setFailed(src)} />;
}

// The session list has IDs only. Keep the list usable while loading details.
export function useLotDetails(ids, version = 0) {
  const key = [...new Set(ids.filter(id => /^\d+$/.test(String(id))))].join(',');
  const [details, setDetails] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const queue = key.split(',').filter(Boolean);
    setDetails({});
    async function worker() {
      while (queue.length && !signal.aborted) {
        const id = queue.shift();
        let entry;
        try {
          const result = await apiRequest('/api/listings/' + id, { signal });
          const items = result.lot.items ?? [];
          const name = items.find(item => item.description)?.description;
          entry = {
            name: name && items.length > 1 ? name + ' (+' + (items.length - 1) + ' more)' : name,
            photo: items.find(item => usable(item.photoUrl))?.photoUrl,
            photos: items.filter(item => usable(item.photoUrl)).map(item => ({ src: item.photoUrl, title: item.description })),
            yard: result.lot.storageSite?.yardName,
            pickup: [result.lot.storageSite?.yardName, result.lot.storageSite?.location].filter(Boolean).join(' — '),
            summary: result.bidSummary,
          };
        } catch {
          entry = { unavailable: true };
        }
        if (!signal.aborted) setDetails(prev => ({ ...prev, [id]: entry }));
      }
    }
    for (let i = 0; i < 4; i++) void worker();
    return () => controller.abort();
  }, [key, version]);
  return details;
}

export function auctionLabel(value) {
  const labels = { SINGLE_VEHICLES: 'Individual vehicles', BULK_AND_SCRAP: 'Bulk lots and scrap',
    SINGLE: 'Single item', BULK: 'Bulk lot', SCRAP: 'Scrap', PENDING_APPROVAL: 'Awaiting approval',
    SCHEDULED: 'Upcoming', LIVE: 'Live', SUSPENDED: 'Paused', DEFAULTED: 'Payment default',
    AWAITING_FINAL_PAYMENT: 'Awaiting final payment', AWAITING_DOWN_PAYMENT: 'Awaiting down payment' };
  return labels[value] ?? (value ? value[0] + value.slice(1).replaceAll('_', ' ').toLowerCase() : '');
}

export function LotPreview({ listing, detail, status }) {
  const state = status === 'SUSPENDED' ? 'Bidding paused' : listing.listingStatus;
  return <>
    <small>Lot {listing.lotId} · {auctionLabel(listing.lotType)} · {auctionLabel(state)}</small>
    <LotGallery photos={detail?.photos} src={detail?.photo} title={detail?.name} />
    {detail?.name && <h3>{detail.name}</h3>}
    {detail?.yard && <span>{detail.yard}</span>}
    {detail?.unavailable && <small role="status">Details unavailable. Try opening the listing.</small>}
  </>;
}


export function LotGallery({ photos, src, title }) {
  const [index, setIndex] = useState(0);
  const images = photos?.length
    ? photos
    : usable(src) ? [{ src, title }] : [];

  if (!images.length) return null;

  const current = index % images.length;

  return (
    <div>
      <LotPhoto
        src={images[current].src}
        title={images[current].title || title}
      />
      {images.length > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            aria-label="Previous photo"
            onClick={() => setIndex((current - 1 + images.length) % images.length)}
          >
            Previous
          </button>
          <small aria-live="polite">{current + 1} / {images.length}</small>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            aria-label="Next photo"
            onClick={() => setIndex((current + 1) % images.length)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

