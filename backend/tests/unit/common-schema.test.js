import { describe, expect, it } from 'vitest';
import {
  buildPaginationMeta,
  idField,
  isoTimestampField,
  paginationQuerySchema,
} from '../../src/utils/common.schema.js';

describe('common.schema', () => {
  describe('idField', () => {
    it('accepts valid positive integer ID strings up to PostgreSQL BIGINT max', () => {
      for (const value of ['1', '42', '100000', '9223372036854775807']) {
        expect(idField.parse(value)).toBe(value);
      }
    });

    it('rejects zero, negative, oversized BIGINT, padded, decimal, non-numeric, and non-string values', () => {
      const invalidValues = [
        '',
        '0',
        '01',
        '-5',
        '1.5',
        ' 1 ',
        'abc',
        '9223372036854775808',
        '99999999999999999999',
        123,
        null,
        undefined,
      ];

      for (const value of invalidValues) {
        expect(idField.safeParse(value).success).toBe(false);
      }
    });
  });

  describe('paginationQuerySchema', () => {
    it('applies defaults when page and limit are omitted', () => {
      expect(paginationQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
      });
    });

    it('parses valid positive integer strings into numbers', () => {
      expect(paginationQuerySchema.parse({ page: '3', limit: '100' })).toEqual({
        page: 3,
        limit: 100,
      });
    });

    it('rejects zero, negative, oversized, malformed, and array pagination params', () => {
      const invalidInputs = [
        { page: '0' },
        { page: '-1' },
        { page: '1.5' },
        { page: '' },
        { page: '1e2' },
        { page: ['1', '2'] },
        { limit: '0' },
        { limit: '101' },
        { limit: 'abc' },
        { limit: '' },
      ];

      for (const input of invalidInputs) {
        expect(paginationQuerySchema.safeParse(input).success).toBe(false);
      }
    });
  });

  describe('isoTimestampField', () => {
    it('accepts ISO-8601 timestamps with explicit UTC or numeric offset', () => {
      for (const value of [
        '2026-12-14T10:00:00Z',
        '2026-12-14T10:00:00.123Z',
        '2026-12-14T12:00:00+02:00',
      ]) {
        expect(isoTimestampField.parse(value)).toBe(value);
      }
    });

    it('rejects offset-less timestamps and invalid date strings', () => {
      for (const value of [
        '2026-12-14',
        '2026-12-14T10:00:00',
        '2026-02-30T10:00:00Z',
        'not-a-date',
      ]) {
        expect(isoTimestampField.safeParse(value).success).toBe(false);
      }
    });
  });

  describe('buildPaginationMeta', () => {
    it('returns zero totalPages and false navigation flags for empty result sets', () => {
      expect(
        buildPaginationMeta({ page: 1, limit: 20, totalItems: 0 }),
      ).toEqual({
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });

      expect(
        buildPaginationMeta({ page: 2, limit: 20, totalItems: 0 }),
      ).toEqual({
        page: 2,
        limit: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
    });

    it('computes totalPages, hasNextPage, and hasPrevPage accurately across pages', () => {
      expect(
        buildPaginationMeta({ page: 1, limit: 10, totalItems: 25 }),
      ).toEqual({
        page: 1,
        limit: 10,
        totalItems: 25,
        totalPages: 3,
        hasNextPage: true,
        hasPrevPage: false,
      });

      expect(
        buildPaginationMeta({ page: 2, limit: 10, totalItems: 25 }),
      ).toEqual({
        page: 2,
        limit: 10,
        totalItems: 25,
        totalPages: 3,
        hasNextPage: true,
        hasPrevPage: true,
      });

      expect(
        buildPaginationMeta({ page: 3, limit: 10, totalItems: 25 }),
      ).toEqual({
        page: 3,
        limit: 10,
        totalItems: 25,
        totalPages: 3,
        hasNextPage: false,
        hasPrevPage: true,
      });
    });
  });
});
