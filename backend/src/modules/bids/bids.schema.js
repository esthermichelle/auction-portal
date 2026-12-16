import { z } from 'zod';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

const moneySchema = z.union([z.string(), z.number()]).transform(String).refine(
  (value) => /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(value) && /[1-9]/.test(value),
  'Bid amount must be positive with at most two decimal places',
);

export const listingParamsSchema = z.object({
  listingId: idField.refine(
    (value) => value.length < 19 || (value.length === 19 && value <= '9223372036854775807'),
    'Listing ID exceeds PostgreSQL BIGINT range',
  ),
});

export const placeBidSchema = z.object({
  bidAmount: moneySchema,
  confirmSelfOutbid: z.boolean().optional().default(false),
}).strict();

export const bidHistoryQuerySchema = paginationQuerySchema.strict();
