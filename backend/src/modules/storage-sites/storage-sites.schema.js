import { z } from 'zod';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

const yardNameField = z
  .string()
  .trim()
  .min(1, 'Yard name is required')
  .max(150, 'Yard name must be at most 150 characters');

const locationField = z
  .string()
  .trim()
  .min(1, 'Location is required')
  .max(300, 'Location must be at most 300 characters');

export const yardIdParamsSchema = z
  .object({
    yardId: idField,
  })
  .strict();

export const listStorageSitesQuerySchema = paginationQuerySchema.strict();

export const createStorageSiteBodySchema = z
  .object({
    yardName: yardNameField,
    location: locationField,
  })
  .strict();

export const updateStorageSiteBodySchema = z
  .object({
    yardName: yardNameField.optional(),
    location: locationField.optional(),
  })
  .strict()
  .refine(
    (data) => data.yardName !== undefined || data.location !== undefined,
    'At least one field must be provided',
  );
