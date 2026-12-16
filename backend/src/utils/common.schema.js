import { z } from 'zod';

const POSITIVE_INT_REGEX = /^[1-9]\d*$/;
const MAX_POSTGRES_BIGINT = '9223372036854775807';

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

/**
 * Validates a positive integer database ID serialized as a string
 * (kept as string to match `pg` BIGINT values).
 */
export const idField = z
  .string()
  .regex(POSITIVE_INT_REGEX, 'Must be a positive integer ID')
  .refine(
    (value) =>
      value.length < MAX_POSTGRES_BIGINT.length ||
      (value.length === MAX_POSTGRES_BIGINT.length &&
        value <= MAX_POSTGRES_BIGINT),
    'ID exceeds PostgreSQL BIGINT range',
  );

// enforces Full ISO-8601 date-time strings that include an explicit timezone (and it's 'z' for UTC)
//rejects Timezone-less strings
export const isoTimestampField = z.iso.datetime({ offset: true });

function createPositiveIntQueryField({ defaultValue, max }) {
  const stringIntSchema = z
    .string()
    .regex(POSITIVE_INT_REGEX, 'Must be a positive integer')
    .transform(Number)
    .refine(Number.isSafeInteger, 'Must be a safe integer');

  const boundedSchema =
    max === undefined
      ? stringIntSchema
      : stringIntSchema.refine(
          (value) => value <= max,
          `Must be at most ${max}`,
        );

  return boundedSchema.optional().transform((value) => value ?? defaultValue);
}

export const paginationQuerySchema = z.object({
  page: createPositiveIntQueryField({ defaultValue: DEFAULT_PAGE }),
  limit: createPositiveIntQueryField({
    defaultValue: DEFAULT_LIMIT,
    max: MAX_LIMIT,
  }),
});

export function buildPaginationMeta({ page, limit, totalItems }) {
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);

  return {
    page,
    limit,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1 && totalPages > 0,
  };
}
