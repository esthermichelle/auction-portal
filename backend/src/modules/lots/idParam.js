import { z } from 'zod';

/**
 * Shared `:id` route-param schema. Bounded to the signed int4 range so
 * oversized ids fail validation with a 400 instead of reaching Postgres
 * (whose bigint columns accept them, but int4-typed comparisons do not).
 */
export const idParamSchema = z.coerce
  .number()
  .int()
  .positive()
  .max(2147483647);

export const idParams = z.object({ id: idParamSchema });
