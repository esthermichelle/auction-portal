import { describe, expect, it } from 'vitest';
import {
  bidderActivityQuerySchema,
  inventoryByStorageSiteQuerySchema,
  managerialReportQuerySchema,
  sellerPerformanceQuerySchema,
  sessionsPerformanceQuerySchema,
} from '../../src/modules/reports/reports.schema.js';

describe('reports.schema', () => {
  describe('managerialReportQuerySchema', () => {
    it('accepts empty query and valid UTC ISO date ranges', () => {
      expect(managerialReportQuerySchema.parse({})).toEqual({});

      expect(
        managerialReportQuerySchema.parse({
          from: '2026-01-01T00:00:00Z',
          to: '2026-03-31T23:59:59Z',
        }),
      ).toEqual({
        from: '2026-01-01T00:00:00Z',
        to: '2026-03-31T23:59:59Z',
      });

      // Equal timestamps are valid (point-in-time window).
      expect(
        managerialReportQuerySchema.parse({
          from: '2026-03-10T12:00:00Z',
          to: '2026-03-10T12:00:00Z',
        }),
      ).toEqual({
        from: '2026-03-10T12:00:00Z',
        to: '2026-03-10T12:00:00Z',
      });
    });

    it('accepts one-sided from or to filters', () => {
      expect(
        managerialReportQuerySchema.parse({ from: '2026-01-01T00:00:00Z' }),
      ).toEqual({ from: '2026-01-01T00:00:00Z' });

      expect(
        managerialReportQuerySchema.parse({ to: '2026-12-31T23:59:59Z' }),
      ).toEqual({ to: '2026-12-31T23:59:59Z' });
    });

    it('rejects from later than to, timezone-less dates, and unknown keys', () => {
      expect(
        managerialReportQuerySchema.safeParse({
          from: '2026-06-01T00:00:00Z',
          to: '2026-05-01T00:00:00Z',
        }).success,
      ).toBe(false);

      expect(
        managerialReportQuerySchema.safeParse({
          from: '2026-01-01',
        }).success,
      ).toBe(false);

      expect(
        managerialReportQuerySchema.safeParse({
          from: '2026-01-01T00:00:00',
        }).success,
      ).toBe(false);

      expect(
        managerialReportQuerySchema.safeParse({
          extra: 'nope',
        }).success,
      ).toBe(false);
    });
  });

  describe('sessionsPerformanceQuerySchema', () => {
    it('applies defaults and accepts valid filters, sorting, and pagination', () => {
      expect(sessionsPerformanceQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
        sortBy: 'startTime',
        sortOrder: 'desc',
      });

      expect(
        sessionsPerformanceQuerySchema.parse({
          page: '2',
          limit: '10',
          sessionStatus: 'CLOSED',
          sessionType: 'SINGLE_VEHICLES',
          sellerId: '5',
          from: '2026-01-01T00:00:00Z',
          to: '2026-12-31T23:59:59Z',
          sortBy: 'realizedRevenue',
          sortOrder: 'asc',
        }),
      ).toEqual({
        page: 2,
        limit: 10,
        sessionStatus: 'CLOSED',
        sessionType: 'SINGLE_VEHICLES',
        sellerId: '5',
        from: '2026-01-01T00:00:00Z',
        to: '2026-12-31T23:59:59Z',
        sortBy: 'realizedRevenue',
        sortOrder: 'asc',
      });
    });

    it('rejects invalid sortBy, sortOrder, inverted dates, and SQL injection attempts', () => {
      expect(
        sessionsPerformanceQuerySchema.safeParse({
          sortBy: 'session_id; DROP TABLE users;--',
        }).success,
      ).toBe(false);
      expect(
        sessionsPerformanceQuerySchema.safeParse({ sortOrder: 'up' }).success,
      ).toBe(false);
      expect(
        sessionsPerformanceQuerySchema.safeParse({
          from: '2026-05-01T00:00:00Z',
          to: '2026-04-01T00:00:00Z',
        }).success,
      ).toBe(false);
      expect(
        sessionsPerformanceQuerySchema.safeParse({ extra: '1' }).success,
      ).toBe(false);
    });
  });

  describe('inventoryByStorageSiteQuerySchema', () => {
    it('applies defaults and accepts valid lotType and sorting', () => {
      expect(inventoryByStorageSiteQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
        sortBy: 'yardName',
        sortOrder: 'asc',
      });

      expect(
        inventoryByStorageSiteQuerySchema.parse({
          lotType: 'SCRAP',
          sortBy: 'totalScrapWeight',
          sortOrder: 'desc',
        }),
      ).toEqual({
        page: 1,
        limit: 20,
        lotType: 'SCRAP',
        sortBy: 'totalScrapWeight',
        sortOrder: 'desc',
      });
    });

    it('rejects invalid lotType, sortBy, pagination bounds, and extra keys', () => {
      expect(
        inventoryByStorageSiteQuerySchema.safeParse({ lotType: 'CAR' }).success,
      ).toBe(false);
      expect(
        inventoryByStorageSiteQuerySchema.safeParse({ sortBy: 'bodyName' })
          .success,
      ).toBe(false);
      expect(
        inventoryByStorageSiteQuerySchema.safeParse({ limit: '101' }).success,
      ).toBe(false);
      expect(
        inventoryByStorageSiteQuerySchema.safeParse({ extra: '1' }).success,
      ).toBe(false);
    });
  });

  describe('bidderActivityQuerySchema', () => {
    it('applies defaults and accepts valid bidder filters and sorting', () => {
      expect(bidderActivityQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
        sortBy: 'totalSpent',
        sortOrder: 'desc',
      });

      expect(
        bidderActivityQuerySchema.parse({
          bidderType: 'DEALER',
          verificationStatus: 'VERIFIED',
          accountStatus: 'DEFAULTED',
          sortBy: 'bidsPlaced',
          sortOrder: 'asc',
        }),
      ).toEqual({
        page: 1,
        limit: 20,
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        accountStatus: 'DEFAULTED',
        sortBy: 'bidsPlaced',
        sortOrder: 'asc',
      });
    });

    it('rejects invalid enums, sortBy, and unknown keys', () => {
      expect(
        bidderActivityQuerySchema.safeParse({ bidderType: 'CORPORATE' })
          .success,
      ).toBe(false);
      expect(
        bidderActivityQuerySchema.safeParse({ sortBy: 'password' }).success,
      ).toBe(false);
      expect(bidderActivityQuerySchema.safeParse({ extra: '1' }).success).toBe(
        false,
      );
    });
  });

  describe('sellerPerformanceQuerySchema', () => {
    it('applies defaults and accepts accountStatus, date range, and sorting', () => {
      expect(sellerPerformanceQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
        sortBy: 'realizedRevenue',
        sortOrder: 'desc',
      });

      expect(
        sellerPerformanceQuerySchema.parse({
          accountStatus: 'ACTIVE',
          from: '2026-01-01T00:00:00Z',
          to: '2026-03-31T23:59:59Z',
          sortBy: 'releasePassesIssued',
          sortOrder: 'asc',
        }),
      ).toEqual({
        page: 1,
        limit: 20,
        accountStatus: 'ACTIVE',
        from: '2026-01-01T00:00:00Z',
        to: '2026-03-31T23:59:59Z',
        sortBy: 'releasePassesIssued',
        sortOrder: 'asc',
      });
    });

    it('rejects inverted date range, invalid sortBy, and unknown keys', () => {
      expect(
        sellerPerformanceQuerySchema.safeParse({
          from: '2026-04-01T00:00:00Z',
          to: '2026-03-01T00:00:00Z',
        }).success,
      ).toBe(false);
      expect(
        sellerPerformanceQuerySchema.safeParse({ sortBy: 'nationalId' })
          .success,
      ).toBe(false);
      expect(
        sellerPerformanceQuerySchema.safeParse({ extra: '1' }).success,
      ).toBe(false);
    });
  });
});
