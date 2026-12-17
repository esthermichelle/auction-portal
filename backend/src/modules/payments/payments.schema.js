import { z } from 'zod';
import {
  PAYMENT_STATUS_VALUES,
  PAYMENT_TYPE_VALUES,
} from '../../config/constants.js';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

export const paymentParamsSchema = z
  .object({
    paymentId: idField,
  })
  .strict();

export const listMyPaymentsQuerySchema = paginationQuerySchema
  .extend({
    paymentType: z.enum(PAYMENT_TYPE_VALUES).optional(),
    paymentStatus: z.enum(PAYMENT_STATUS_VALUES).optional(),
  })
  .strict();

export const refundParticipationParamsSchema = z
  .object({
    sessionId: idField,
    bidderId: idField,
  })
  .strict();

export const refundDepositBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, 'Refund reason cannot be empty')
      .max(500, 'Refund reason cannot exceed 500 characters')
      .optional(),
  })
  .strict()
  .default({});
