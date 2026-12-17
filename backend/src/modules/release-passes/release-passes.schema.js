import { z } from 'zod';
import { idField, paginationQuerySchema } from '../../utils/common.schema.js';

const RELEASE_PASS_CODE_REGEX = /^RP-[0-9A-F]{12}$/;

export const releasePassListingParamsSchema = z
  .object({
    listingId: idField,
  })
  .strict();

export const listMyReleasePassesQuerySchema = paginationQuerySchema.strict();

export const verifyReleasePassParamsSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(
        z
          .string()
          .regex(
            RELEASE_PASS_CODE_REGEX,
            'Release pass code must match format RP-XXXXXXXXXXXX',
          ),
      ),
  })
  .strict();
