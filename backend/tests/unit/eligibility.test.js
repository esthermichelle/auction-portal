import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

vi.mock('../../src/db/pool.js', () => ({ withTransaction: vi.fn() }));

vi.mock(
  '../../src/modules/participations/participations.repository.js',
  () => ({
    findEligibilityContext: vi.fn(),
  }),
);

import { findEligibilityContext } from '../../src/modules/participations/participations.repository.js';
import { checkEligibility } from '../../src/modules/participations/participations.service.js';

function mockBidder(overrides = {}) {
  findEligibilityContext.mockResolvedValueOnce({
    accountStatus: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    bidderType: 'INDIVIDUAL',
    sessionId: '1',
    sessionType: 'SINGLE_VEHICLES',
    taxCardExpiryDate: null,
    ...overrides,
  });
}

describe('checkEligibility', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T23:30:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows an active and verified individual bidder', async () => {
    mockBidder();

    const result = await checkEligibility(28, 1);

    expect(result).toEqual({
      eligible: true,
      reasons: [],
    });
  });

  it.each(['SUSPENDED', 'BANNED', 'DEFAULTED'])(
    'rejects an account with status %s',
    async (accountStatus) => {
      mockBidder({ accountStatus });

      const result = await checkEligibility(28, 1);

      expect(result).toEqual({
        eligible: false,
        reasons: ['Account is not active'],
      });
    },
  );

  it.each(['PENDING', 'REJECTED'])(
    'rejects a bidder with verification status %s',
    async (verificationStatus) => {
      mockBidder({ verificationStatus });

      const result = await checkEligibility(28, 1);

      expect(result).toEqual({
        eligible: false,
        reasons: ['Bidder is not verified'],
      });
    },
  );

  it('rejects a dealer with expired verification', async () => {
    mockBidder({
      bidderType: 'DEALER',
      verificationStatus: 'EXPIRED',
      taxCardExpiryDate: '2026-06-16',
    });

    const result = await checkEligibility(28, 1);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Bidder is not verified'],
    });
  });

  it.each(['2026-06-15', '2026-06-16'])(
    'allows a dealer whose tax card expires on %s',
    async (taxCardExpiryDate) => {
      mockBidder({
        bidderType: 'DEALER',
        taxCardExpiryDate,
      });

      const result = await checkEligibility(28, 1);

      expect(result).toEqual({
        eligible: true,
        reasons: [],
      });
    },
  );

  it.each(['2026-06-14', null])(
    'rejects a dealer whose tax card expiry is %s',
    async (taxCardExpiryDate) => {
      mockBidder({
        bidderType: 'DEALER',
        taxCardExpiryDate,
      });

      const result = await checkEligibility(28, 1);

      expect(result).toEqual({
        eligible: false,
        reasons: ['Dealer tax card has expired'],
      });
    },
  );

  it('returns all eligibility failure reasons', async () => {
    mockBidder({
      accountStatus: 'DEFAULTED',
      verificationStatus: 'EXPIRED',
      bidderType: 'DEALER',
      taxCardExpiryDate: '2026-06-14',
    });

    const result = await checkEligibility(28, 1);

    expect(result).toEqual({
      eligible: false,
      reasons: [
        'Account is not active',
        'Bidder is not verified',
        'Dealer tax card has expired',
      ],
    });
  });

  it('rejects a nonexistent bidder', async () => {
    findEligibilityContext.mockResolvedValueOnce(null);

    const result = await checkEligibility(999, 1);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Bidder not found'],
    });
  });

  it('rejects a nonexistent auction session', async () => {
    mockBidder({ sessionId: null });

    const result = await checkEligibility(28, 999);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Auction session not found'],
    });
  });

  it('rejects an individual in a bulk and scrap session', async () => {
    mockBidder({ sessionType: 'BULK_AND_SCRAP' });
    expect(await checkEligibility(28, 1)).toEqual({ eligible: false, reasons: ['Only dealers can participate in bulk and scrap sessions'] });
  });

  it('allows a verified dealer in a bulk and scrap session', async () => {
    mockBidder({ sessionType: 'BULK_AND_SCRAP', bidderType: 'DEALER', taxCardExpiryDate: '2026-06-15' });
    expect(await checkEligibility(28, 1)).toEqual({ eligible: true, reasons: [] });
  });

  it('rejects an unsupported session type', async () => {
    mockBidder({ sessionType: 'STANDARD' });
    expect(await checkEligibility(28, 1)).toEqual({ eligible: false, reasons: ['Unsupported auction session type'] });
  });

  it('calls the repository without an explicit client', async () => {
    mockBidder();

    await checkEligibility(28, 1);

    expect(findEligibilityContext).toHaveBeenCalledExactlyOnceWith(
      28,
      1,
      undefined,
    );
  });

  it('passes the supplied transaction client to the repository', async () => {
    mockBidder();

    const client = {};

    await checkEligibility(28, 1, client);

    expect(findEligibilityContext).toHaveBeenCalledExactlyOnceWith(
      28,
      1,
      client,
    );
  });
});
