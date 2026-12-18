import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  publishBidPlaced,
  publishSessionUpdated,
  realtimeBus,
} from '../../src/realtime/realtime.events.js';

afterEach(() => {
  realtimeBus.removeAllListeners('event');
  vi.restoreAllMocks();
});

describe('realtime events', () => {
  it('publishes an anonymized bid:placed with string ids, minimumNextBid, and ISO timestamp', () => {
    const seen = [];
    realtimeBus.on('event', (event) => seen.push(event));

    publishBidPlaced({
      sessionId: 7,
      listingId: 9,
      bidId: 11,
      bidAmount: '10500.00',
      minimumNextBid: '11000.00',
      bidTimestamp: new Date('2026-12-17T10:00:00.000Z'),
      bidderId: '42',
    });

    expect(seen).toEqual([
      {
        type: 'bid:placed',
        sessionId: '7',
        listingId: '9',
        bidId: '11',
        bidAmount: '10500.00',
        minimumNextBid: '11000.00',
        bidTimestamp: '2026-12-17T10:00:00.000Z',
      },
    ]);
  });

  it('publishes session:updated with ISO endTime and omits endTime when undefined', () => {
    const seen = [];
    realtimeBus.on('event', (event) => seen.push(event));

    publishSessionUpdated({ sessionId: '3', sessionStatus: 'LIVE' });
    publishSessionUpdated({
      sessionId: '3',
      sessionStatus: 'SUSPENDED',
      endTime: new Date('2026-12-17T12:00:00.000Z'),
      sellerId: '5',
    });

    expect(seen).toEqual([
      { type: 'session:updated', sessionId: '3', sessionStatus: 'LIVE' },
      {
        type: 'session:updated',
        sessionId: '3',
        sessionStatus: 'SUSPENDED',
        endTime: '2026-12-17T12:00:00.000Z',
      },
    ]);
  });

  it('never throws into the caller when a listener fails', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    realtimeBus.on('event', () => {
      throw new Error('listener broke');
    });

    expect(() =>
      publishSessionUpdated({ sessionId: '1', sessionStatus: 'LIVE' }),
    ).not.toThrow();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
