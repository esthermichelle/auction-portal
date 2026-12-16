import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { pool } from '../../src/db/pool.js';
import { resetDatabase } from '../helpers/db.js';
import { createBidder, createSession } from '../helpers/factories.js';
import { checkEligibility } from '../../src/modules/participations/participations.service.js';

function utcDate(offsetDays = 0) {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + offsetDays);

  return date.toISOString().slice(0, 10);
}

function createFutureSession(overrides = {}) {
  return createSession({
    startTime: `${utcDate(1)}T10:00:00Z`,
    endTime: `${utcDate(5)}T10:00:00Z`,
    sessionStatus: 'SCHEDULED',
    sessionType: 'SINGLE_VEHICLES',
    ...overrides,
  });
}

describe('Eligibility Service Integration', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('allows an active and verified individual bidder', async () => {
    const bidder = await createBidder();
    const session = await createFutureSession();

    const result = await checkEligibility(
      bidder.userId,
      session.sessionId,
    );

    expect(result).toEqual({
      eligible: true,
      reasons: [],
    });
  });

  it.each(['SUSPENDED', 'BANNED', 'DEFAULTED'])(
    'rejects a bidder with account status %s',
    async (accountStatus) => {
      const bidder = await createBidder({ accountStatus });
      const session = await createFutureSession();

      const result = await checkEligibility(
        bidder.userId,
        session.sessionId,
      );

      expect(result).toEqual({
        eligible: false,
        reasons: ['Account is not active'],
      });
    },
  );

  it('rejects a bidder with pending verification', async () => {
    const bidder = await createBidder({
      verificationStatus: 'PENDING',
    });

    const session = await createFutureSession();

    const result = await checkEligibility(
      bidder.userId,
      session.sessionId,
    );

    expect(result).toEqual({
      eligible: false,
      reasons: ['Bidder is not verified'],
    });
  });

  it('rejects a dealer with EXPIRED verification', async () => {
    const bidder = await createBidder({
      bidderType: 'DEALER',
      verificationStatus: 'EXPIRED',
      taxCardExpiryDate: utcDate(-1),
    });

    const session = await createFutureSession();

    const result = await checkEligibility(
      bidder.userId,
      session.sessionId,
    );

    expect(result).toEqual({
      eligible: false,
      reasons: [
        'Bidder is not verified',
        'Dealer tax card has expired',
      ],
    });
  });

  it.each([
    [-1, false],
    [0, true],
    [1, true],
  ])(
    'checks tax card expiry offset %i days',
    async (offsetDays, expectedEligibility) => {
      const bidder = await createBidder({
        bidderType: 'DEALER',
        taxCardExpiryDate: utcDate(offsetDays),
      });

      const session = await createFutureSession();

      const result = await checkEligibility(
        bidder.userId,
        session.sessionId,
      );

      expect(result).toEqual({
        eligible: expectedEligibility,
        reasons: expectedEligibility
          ? []
          : ['Dealer tax card has expired'],
      });
    },
  );
  it.each([
    ['INDIVIDUAL', 'SINGLE_VEHICLES', true],
    ['DEALER', 'SINGLE_VEHICLES', true],
    ['INDIVIDUAL', 'BULK_AND_SCRAP', false],
    ['DEALER', 'BULK_AND_SCRAP', true],
  ])('checks %s eligibility for %s', async (bidderType, sessionType, eligible) => {
    const bidder = await createBidder({ bidderType, taxCardExpiryDate: utcDate(1) });
    const session = await createFutureSession({ sessionType });
    expect((await checkEligibility(bidder.userId, session.sessionId)).eligible).toBe(eligible);
  });

  it('rejects a legacy unsupported session type', async () => {
    const bidder = await createBidder();
    const session = await createFutureSession({ sessionType: 'STANDARD' });
    expect(await checkEligibility(bidder.userId, session.sessionId)).toEqual({
      eligible: false, reasons: ['Unsupported auction session type'],
    });
  });
});
