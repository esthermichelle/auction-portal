import { AppError } from '../errors/AppError.js';

const REQUEST_PARTS = ['params', 'query', 'body'];

export function validateRequest(schemas) {
  if (!schemas || typeof schemas !== 'object') {
    throw new TypeError(
      'validateRequest expects an object with optional params, query, and/or body Zod schemas.',
    );
  }

  return (req, _res, next) => {
    const validated = {};
    const details = [];

    for (const part of REQUEST_PARTS) {
      const schema = schemas[part];
      if (!schema) {
        continue;
      }

      const result = schema.safeParse(req[part]);
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({
            location: part,
            path: issue.path.map(String).join('.'),
            message: issue.message,
          });
        }
      }
    }

    if (details.length > 0) {
      next(new AppError(400, 'Validation failed', details));
      return;
    }

    req.validated = validated;
    next();
  };
}
