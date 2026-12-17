import { z } from 'zod';
import { isoTimestampField } from '../../utils/common.schema.js';

export function addDateRangeCheck(schema) {
  return schema.superRefine((data, ctx) => {
    if (data.from && data.to && Date.parse(data.from) > Date.parse(data.to)) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'from must be earlier than or equal to to',
      });
    }
  });
}

export const managerialReportQuerySchema = addDateRangeCheck(
  z
    .object({
      from: isoTimestampField.optional(),
      to: isoTimestampField.optional(),
    })
    .strict(),
);
