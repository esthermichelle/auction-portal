import { z } from 'zod';

// PostgreSQL BIGINT identifier.
const idSchema = z.string().refine(
  (value) =>
    /^[1-9]\d{0,18}$/.test(value) &&
    BigInt(value) <= 9223372036854775807n,
  'Invalid ID',
);

// PostgreSQL NUMERIC(14, 2).
const moneySchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine(
    (value) =>
      /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(value) &&
      Number(value) > 0,
    'Bid amount must be positive with at most two decimal places',
  );

export const placeBidSchema = z
  .object({
    listing_id: idSchema,
    bid_amount: moneySchema,
  })
  .strict();

export const listingParamsSchema = z.object({
  id: idSchema,
});

export const bidHistoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();
