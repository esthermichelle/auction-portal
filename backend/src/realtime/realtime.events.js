import { EventEmitter } from 'node:events';

/**
 * In-process bus between services and the WebSocket server. Services publish
 * only AFTER their transaction commits, so clients never see rolled-back data.
 * Nothing is listening when the realtime server isn't attached (e.g. tests).
 */
export const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(0);

export const REALTIME_EVENTS = Object.freeze({
  BID_PLACED: 'bid:placed',
  SESSION_UPDATED: 'session:updated',
});

// A broken listener must never turn an already-committed write into an error.
function publish(type, payload) {
  try {
    realtimeBus.emit('event', { type, ...payload });
  } catch (err) {
    console.error(`[realtime] failed to publish ${type}:`, err);
  }
}

function toIsoTimestamp(value) {
  return value instanceof Date ? value.toISOString() : value;
}

// Anonymized on purpose: public bid history exposes no bidder identity.
export function publishBidPlaced({
  sessionId,
  listingId,
  bidId,
  bidAmount,
  minimumNextBid,
  bidTimestamp,
}) {
  publish(REALTIME_EVENTS.BID_PLACED, {
    sessionId: String(sessionId),
    listingId: String(listingId),
    bidId: String(bidId),
    bidAmount,
    minimumNextBid,
    bidTimestamp: toIsoTimestamp(bidTimestamp),
  });
}

export function publishSessionUpdated({ sessionId, sessionStatus, endTime }) {
  publish(REALTIME_EVENTS.SESSION_UPDATED, {
    sessionId: String(sessionId),
    sessionStatus,
    ...(endTime !== undefined ? { endTime: toIsoTimestamp(endTime) } : {}),
  });
}
