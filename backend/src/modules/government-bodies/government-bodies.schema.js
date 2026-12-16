import { z } from 'zod';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

const bodyNameField = z
  .string()
  .trim()
  .min(1, 'Government body name is required')
  .max(150, 'Government body name must be at most 150 characters');

const createContactInformationField = z
  .string()
  .trim()
  .max(500, 'Contact information must be at most 500 characters')
  .nullish()
  .transform((value) => (value === '' || value === undefined ? null : value));

// PATCH on a nullable column needs 3 states so the repository can tell:
// - undefined (field omitted) -> leave existing DB value untouched
// - null or "" (normalized to null) -> clear DB column to NULL
// - non-empty string -> replace DB column with the new value
const patchContactInformationField = z
  .string()
  .trim()
  .max(500, 'Contact information must be at most 500 characters')
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    return value === '' ? null : value;
  });

export const bodyIdParamsSchema = z
  .object({
    bodyId: idField,
  })
  .strict();

export const listGovernmentBodiesQuerySchema = paginationQuerySchema.strict();

export const createGovernmentBodyBodySchema = z
  .object({
    bodyName: bodyNameField,
    contactInformation: createContactInformationField,
  })
  .strict();

export const updateGovernmentBodyBodySchema = z
  .object({
    bodyName: bodyNameField.optional(),
    contactInformation: patchContactInformationField,
  })
  .strict()
  .refine(
    (data) =>
      data.bodyName !== undefined || data.contactInformation !== undefined,
    'At least one field must be provided',
  );
