import { z } from 'zod';
import { idField } from '../../utils/common.schema.js';

export const participationParamsSchema = z.object({
  sessionId: idField.refine(
    (value) => value.length < 19 || (value.length === 19 && value <= '9223372036854775807'),
    'Session ID exceeds BIGINT range',
  ),
});
