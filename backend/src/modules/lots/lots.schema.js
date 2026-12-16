import { z } from 'zod';
import {
  ITEM_TYPES,
  LOT_STATUS_VALUES,
  LOT_TYPES,
  LOT_TYPE_VALUES,
} from '../../config/constants.js';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

const MAX_POSTGRES_INT4 = 2147483647;
// Up to 10 integer digits and 2 decimal places for NUMERIC(12, 2), strictly > 0.
const POSITIVE_WEIGHT_REGEX = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/;

function hasControlChar(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isValidHttpsUrl(value) {
  if (value.length > 2048 || /\s/.test(value) || hasControlChar(value)) {
    return false;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

const descriptionField = z
  .string()
  .trim()
  .min(1, 'Description is required')
  .max(1000, 'Description must be at most 1000 characters');

const createPhotoUrlField = z
  .string()
  .trim()
  .nullish()
  .transform((value) => (value === '' || value === undefined ? null : value))
  .refine(
    (value) => value === null || isValidHttpsUrl(value),
    'Photo URL must be a valid https:// URL',
  );

// Distinguish omitted (keep existing) from explicit null/empty string (clear column).
const patchPhotoUrlField = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    return value === '' ? null : value;
  })
  .refine(
    (value) => value === undefined || value === null || isValidHttpsUrl(value),
    'Photo URL must be a valid https:// URL',
  );

const createBodyIdField = idField
  .nullish()
  .transform((value) => value ?? null);
const patchBodyIdField = idField.nullable().optional();

const chassisNumberField = z
  .string()
  .trim()
  .min(1, 'Chassis number is required')
  .max(100, 'Chassis number must be at most 100 characters');

const engineCcIntField = z
  .number()
  .int('Engine CC must be an integer')
  .min(1, 'Engine CC must be greater than 0')
  .max(MAX_POSTGRES_INT4, 'Engine CC exceeds maximum allowed value');

const createEngineCcField = engineCcIntField
  .nullish()
  .transform((value) => value ?? null);
const patchEngineCcField = engineCcIntField.nullable().optional();

const createConditionField = z
  .string()
  .trim()
  .max(500, 'Condition must be at most 500 characters')
  .nullish()
  .transform((value) => (value === '' || value === undefined ? null : value));

const patchConditionField = z
  .string()
  .trim()
  .max(500, 'Condition must be at most 500 characters')
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    return value === '' ? null : value;
  });

const materialTypeField = z
  .string()
  .trim()
  .min(1, 'Material type is required')
  .max(150, 'Material type must be at most 150 characters');

// Keep weights as decimal strings for PostgreSQL NUMERIC(12, 2).
const estimatedWeightField = z
  .union([z.string(), z.number()])
  .transform((value) =>
    typeof value === 'string' ? value.trim() : String(value),
  )
  .refine(
    (value) => POSITIVE_WEIGHT_REGEX.test(value) && /[1-9]/.test(value),
    'Estimated weight must be positive with at most two decimal places',
  );

const createCarItemSchema = z
  .object({
    itemType: z.literal(ITEM_TYPES.CAR),
    description: descriptionField,
    photoUrl: createPhotoUrlField,
    bodyId: createBodyIdField,
    chassisNumber: chassisNumberField,
    engineCc: createEngineCcField,
    condition: createConditionField,
  })
  .strict();

const createScrapItemSchema = z
  .object({
    itemType: z.literal(ITEM_TYPES.SCRAP),
    description: descriptionField,
    photoUrl: createPhotoUrlField,
    bodyId: createBodyIdField,
    materialType: materialTypeField,
    estimatedWeight: estimatedWeightField,
  })
  .strict();

export const addLotItemBodySchema = z.discriminatedUnion('itemType', [
  createCarItemSchema,
  createScrapItemSchema,
]);

export const lotIdParamsSchema = z
  .object({
    lotId: idField,
  })
  .strict();

export const itemIdParamsSchema = z
  .object({
    itemId: idField,
  })
  .strict();

export const listLotsQuerySchema = paginationQuerySchema
  .extend({
    lotType: z.enum(LOT_TYPE_VALUES).optional(),
    lotStatus: z.enum(LOT_STATUS_VALUES).optional(),
    yardId: idField.optional(),
    bodyId: idField.optional(),
  })
  .strict();

export const createLotBodySchema = z
  .object({
    lotType: z.enum(LOT_TYPE_VALUES),
    yardId: idField,
    items: z
      .array(addLotItemBodySchema)
      .min(1, 'At least one item is required'),
  })
  .strict()
  .superRefine((data, ctx) => {
    const expectedItemType =
      data.lotType === LOT_TYPES.SCRAP ? ITEM_TYPES.SCRAP : ITEM_TYPES.CAR;

    if (data.lotType === LOT_TYPES.SINGLE && data.items.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'SINGLE lots must contain exactly 1 CAR item',
      });
    }

    if (data.lotType === LOT_TYPES.BULK && data.items.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'BULK lots must contain at least 2 CAR items',
      });
    }

    const seenChassis = new Set();

    data.items.forEach((item, index) => {
      if (item.itemType !== expectedItemType) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'itemType'],
          message: `${data.lotType} lots can only contain ${expectedItemType} items`,
        });
      }

      if (item.itemType === ITEM_TYPES.CAR) {
        const normalizedChassis = item.chassisNumber.toLowerCase();
        if (seenChassis.has(normalizedChassis)) {
          ctx.addIssue({
            code: 'custom',
            path: ['items', index, 'chassisNumber'],
            message: 'Duplicate chassis number within the same lot',
          });
        } else {
          seenChassis.add(normalizedChassis);
        }
      }
    });
  });

export const updateLotBodySchema = z
  .object({
    yardId: idField,
  })
  .strict();

export const updateItemBodySchema = z
  .object({
    description: descriptionField.optional(),
    photoUrl: patchPhotoUrlField,
    bodyId: patchBodyIdField,
    chassisNumber: chassisNumberField.optional(),
    engineCc: patchEngineCcField,
    condition: patchConditionField,
    materialType: materialTypeField.optional(),
    estimatedWeight: estimatedWeightField.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasAnyField = Object.values(data).some(
      (value) => value !== undefined,
    );
    if (!hasAnyField) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one field must be provided',
      });
      return;
    }

    const hasCarField =
      data.chassisNumber !== undefined ||
      data.engineCc !== undefined ||
      data.condition !== undefined;
    const hasScrapField =
      data.materialType !== undefined || data.estimatedWeight !== undefined;

    if (hasCarField && hasScrapField) {
      ctx.addIssue({
        code: 'custom',
        message: 'Cannot combine CAR and SCRAP fields in the same update',
      });
    }
  });
