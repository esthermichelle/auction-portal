import { z } from 'zod';
import { SESSION_TYPE_VALUES } from '../../config/constants.js';
import { idField, isoTimestampField } from '../../utils/common.schema.js';

// Keep monetary values as decimal strings for PostgreSQL NUMERIC(14, 2).
const moneySchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine(
    (value) =>
      /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(value) && /[1-9]/.test(value),
    'Amount must be positive with at most two decimal places',
  );

// Reuse the shared positive ID validator and keep the original BIGINT bound.
const sessionIdField = idField.refine(
  (value) =>
    value.length < 19 ||
    (value.length === 19 && value <= '9223372036854775807'),
  'ID exceeds PostgreSQL BIGINT range',
);

export const createSessionSchema = z
  .object({
    startTime: isoTimestampField,
    endTime: isoTimestampField,
    depositAmount: moneySchema,
    sessionType: z.enum(SESSION_TYPE_VALUES),
  })
  .strict();

export const sessionParamsSchema = z.object({ id: sessionIdField });

export const addListingSchema = z
  .object({
    lotId: sessionIdField,
    startingPrice: moneySchema,
    minBidIncrement: moneySchema,
  })
  .strict();

export const cancelSessionSchema = z
  .object({
    reason: z.string().trim().min(1, 'Cancellation reason is required'),
  })
  .strict();
