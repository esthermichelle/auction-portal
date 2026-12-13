import { z } from 'zod';

/**
 * Shared `:id` route-param schema. The id columns are BIGINT IDENTITY,
 * so the full bigint range is accepted — bounded only by
 * Number.MAX_SAFE_INTEGER, above which a JS number can no longer
 * represent the id exactly; those fail validation with a 400 instead
 * of reaching Postgres with a lossy value. Ids within the bound that
 * do not exist are handled by the services with a 404.
 */
export const idParamSchema = z.coerce
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

export const idParams = z.object({ id: idParamSchema });
