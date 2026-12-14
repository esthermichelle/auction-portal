import { AppError } from '../errors/AppError.js';

const REQUEST_PARTS = ['params', 'query', 'body'];
//params => router params => ex /:id
//query => query parameters => ?key=value
//in express 5 req.query is immutable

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
      return next(new AppError(400, 'Validation failed', details));
    }

    req.validated = validated;
    next();
  };
}

//validated starts empty {}
//then takes a key "part" => = {[part]: result.data}
//but notice part is 'params'/ 'query'/ 'body' at runtime
//so we later for ex use: req.validated.body to access the body
//or req.validated.query to access query parameters
