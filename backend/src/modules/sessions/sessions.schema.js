import { z } from 'zod';

const moneySchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine(
    (value) =>
      /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(value) && Number(value) > 0,
    'Amount must be positive with at most two decimal places',
  );

export const createSessionSchema = z
  .object({
    start_time: z.string().datetime({ offset: true }),
    end_time: z.string().datetime({ offset: true }),
    deposit_amount: moneySchema,
    session_type: z.string().trim().min(1),
  })
  .strict();
const idSchema = z
  .string()
  .refine(
    (value) =>
      /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n,
    'Invalid ID',
  );

export const sessionParamsSchema = z.object({
  id: idSchema,
});

export const addListingSchema = z
  .object({
    lot_id: idSchema,
    starting_price: moneySchema,
    min_bid_increment: moneySchema,
  })
  .strict();
