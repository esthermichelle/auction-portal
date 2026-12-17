import { z } from 'zod';
import { LISTING_STATUSES } from '../../config/constants.js';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

export const listingParamsSchema = z.object({
  listingId: idField,
});

const WON_LISTING_STATUS_VALUES = Object.freeze([
  LISTING_STATUSES.PENDING_APPROVAL,
  LISTING_STATUSES.AWAITING_DOWN_PAYMENT,
  LISTING_STATUSES.AWAITING_FINAL_PAYMENT,
  LISTING_STATUSES.PAID,
  LISTING_STATUSES.REJECTED,
  LISTING_STATUSES.DEFAULTED,
]);

export const listMyWinsQuerySchema = paginationQuerySchema
  .extend({
    listingStatus: z.enum(WON_LISTING_STATUS_VALUES).optional(),
  })
  .strict();
