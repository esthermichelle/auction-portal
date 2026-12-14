import { z } from 'zod';

export const registrationParamsSchema = z.object({
  id: z
    .string()
    .refine(
      (value) =>
        /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n,
      'Invalid session ID',
    ),
});
