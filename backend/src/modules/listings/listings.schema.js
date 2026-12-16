import { z } from 'zod';
import { idField } from '../../utils/common.schema.js';

export const listingParamsSchema = z.object({
  listingId: idField,
});
