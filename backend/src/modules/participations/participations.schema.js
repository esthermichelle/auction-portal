import { z } from 'zod';
import { REFUND_STATUS_VALUES } from '../../config/constants.js';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

export const participationParamsSchema = z.object({
  sessionId: idField.refine(
    (value) => value.length < 19 || (value.length === 19 && value <= '9223372036854775807'),
    'Session ID exceeds BIGINT range',
  ),
});

export const listSessionParticipationsQuerySchema = paginationQuerySchema
  .extend({
    refundStatus: z.enum(REFUND_STATUS_VALUES).optional(),
  })
  .strict();
