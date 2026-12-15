import { z } from 'zod';
import {
  AUDIT_ACTION_TYPE_VALUES,
  AUDIT_ACTOR_TYPE_VALUES,
  AUDIT_LOG_TYPE_VALUES,
} from '../../config/constants.js';
import {
  idField,
  isoTimestampField,
  paginationQuerySchema,
} from '../../utils/common.schema.js';

//GET /api/audit-logs/:logId
export const auditLogIdParamsSchema = z
  .object({
    logId: idField,
  })
  .strict();

//schema for query params on: GET /api/audit-logs
export const listAuditLogsQuerySchema = paginationQuerySchema
  .extend({
    logType: z.enum(AUDIT_LOG_TYPE_VALUES).optional(),
    actorType: z.enum(AUDIT_ACTOR_TYPE_VALUES).optional(),
    actionType: z.enum(AUDIT_ACTION_TYPE_VALUES).optional(),
    adminId: idField.optional(),
    targetUserId: idField.optional(),
    sessionId: idField.optional(),
    from: isoTimestampField.optional(),
    to: isoTimestampField.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.from && data.to && Date.parse(data.from) > Date.parse(data.to)) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'from must be earlier than or equal to to',
      });
    }
  });
