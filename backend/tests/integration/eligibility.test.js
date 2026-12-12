import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';

import { createBidder, createSession } from '../helpers/factories.js';

import { checkEligibility } from '../../src/services/eligibility.service.js';

describe('Eligibility Service Integration', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('allows an active and verified individual bidder', async () => {
    const bidder = await createBidder();
    const session = await createSession();

    const result = await checkEligibility(bidder.userId, session.sessionId);

    expect(result).toEqual({
      eligible: true,
      reasons: [],
    });
  });

  it('rejects a suspended bidder', async () => {
    const bidder = await createBidder({
      accountStatus: 'SUSPENDED',
    });

    const session = await createSession();

    const result = await checkEligibility(bidder.userId, session.sessionId);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Account is not active'],
    });
  });

  it('rejects a bidder with pending verification', async () => {
    const bidder = await createBidder({
      verificationStatus: 'PENDING',
    });

    const session = await createSession();

    const result = await checkEligibility(bidder.userId, session.sessionId);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Bidder is not verified'],
    });
  });

  it.each([
    ['2026-12-19', false],
    ['2026-12-20', false],
    ['2026-12-21', true],
  ])(
    'checks tax card expiry %s — expected eligibility: %s',
    async (expiryDate, expectedEligibility) => {
      const bidder = await createBidder({
        bidderType: 'DEALER',
        taxCardExpiryDate: expiryDate,
      });

      const session = await createSession({
        startTime: '2026-12-15T10:00:00Z',
        endTime: '2026-12-19T22:30:00Z',
      });

      const result = await checkEligibility(bidder.userId, session.sessionId);

      expect(result).toEqual({
        eligible: expectedEligibility,
        reasons: expectedEligibility
          ? []
          : ['Tax card must expire after the auction session ends'],
      });
    },
  );
});
