import { describe, expect, it } from 'vitest';
import { managerialReportQuerySchema } from '../../src/modules/reports/reports.schema.js';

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
});
