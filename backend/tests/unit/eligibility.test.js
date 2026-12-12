import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pool: {
    query: vi.fn(),
  },
}));

import { pool } from '../../src/db/pool.js';
import { checkEligibility } from '../../src/services/eligibility.service.js';

// Reusable mock database client
function createMockClient(overrides = {}) {
  return {
    query: vi.fn().mockResolvedValue({
      rows: [
        {
          account_status: 'ACTIVE',
          verification_status: 'VERIFIED',
          bidder_type: 'INDIVIDUAL',
          session_id: '1',
          tax_card_valid: null,
          ...overrides,
        },
      ],
    }),
  };
}

describe('checkEligibility', () => {
  // Test 1: Eligible individual bidder
  it('allows an active and verified individual bidder', async () => {
    const client = createMockClient();

    const result = await checkEligibility(28, 1, client);

    expect(result).toEqual({
      eligible: true,
      reasons: [],
    });
  });

  // Tests 2-3: Invalid account status
  it.each(['SUSPENDED', 'BANNED'])(
    'rejects an account with status %s',
    async (status) => {
      const client = createMockClient({
        account_status: status,
      });

      const result = await checkEligibility(28, 1, client);

      expect(result).toEqual({
        eligible: false,
        reasons: ['Account is not active'],
      });
    },
  );

  // Tests 4-5: Invalid verification status
  it.each(['PENDING', 'REJECTED'])(
    'rejects a bidder with verification status %s',
    async (status) => {
      const client = createMockClient({
        verification_status: status,
      });

      const result = await checkEligibility(28, 1, client);

      expect(result).toEqual({
        eligible: false,
        reasons: ['Bidder is not verified'],
      });
    },
  );

  // Test 6: Expired dealer verification
  it('rejects a dealer with expired verification', async () => {
    const client = createMockClient({
      bidder_type: 'DEALER',
      verification_status: 'EXPIRED',
      tax_card_valid: true,
    });

    const result = await checkEligibility(28, 1, client);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Bidder is not verified'],
    });
  });

  // Test 7: Eligible dealer
  it('allows a dealer with a valid tax card', async () => {
    const client = createMockClient({
      bidder_type: 'DEALER',
      tax_card_valid: true,
    });

    const result = await checkEligibility(28, 1, client);

    expect(result).toEqual({
      eligible: true,
      reasons: [],
    });
  });

  // Tests 8-9: Invalid or missing tax card
  it.each([false, null])(
    'rejects a dealer when tax_card_valid is %s',
    async (taxCardValid) => {
      const client = createMockClient({
        bidder_type: 'DEALER',
        tax_card_valid: taxCardValid,
      });

      const result = await checkEligibility(28, 1, client);

      expect(result).toEqual({
        eligible: false,
        reasons: ['Tax card must expire after the auction session ends'],
      });
    },
  );

  // Test 10: Multiple failed conditions
  it('returns all eligibility failure reasons', async () => {
    const client = createMockClient({
      account_status: 'SUSPENDED',
      verification_status: 'PENDING',
      bidder_type: 'DEALER',
      tax_card_valid: false,
    });

    const result = await checkEligibility(28, 1, client);

    expect(result).toEqual({
      eligible: false,
      reasons: [
        'Account is not active',
        'Bidder is not verified',
        'Tax card must expire after the auction session ends',
      ],
    });
  });

  // Test 11: Bidder does not exist
  it('rejects a nonexistent bidder', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({
        rows: [],
      }),
    };

    const result = await checkEligibility(999, 1, client);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Bidder not found'],
    });
  });

  // Test 12: Auction session does not exist
  it('rejects a nonexistent auction session', async () => {
    const client = createMockClient({
      session_id: null,
    });

    const result = await checkEligibility(28, 999, client);

    expect(result).toEqual({
      eligible: false,
      reasons: ['Auction session not found'],
    });
  });

  // Test 13: Default database pool
  it('uses the default pool when no client is provided', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [
        {
          account_status: 'ACTIVE',
          verification_status: 'VERIFIED',
          bidder_type: 'INDIVIDUAL',
          session_id: '1',
          tax_card_valid: null,
        },
      ],
    });

    const result = await checkEligibility(28, 1);

    expect(pool.query).toHaveBeenCalledWith(expect.any(String), [28, 1]);

    expect(result).toEqual({
      eligible: true,
      reasons: [],
    });
  });
});
