import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import { validateRequest } from '../../middlewares/validateRequest.js';

import { registrationParamsSchema } from './registration.schema.js';
import { createRegistrationController } from './registration.controller.js';

export function createRegistrationRouter(checkEligibility) {
  const router = Router();

  router.post(
    '/:id/register',
    authenticate,
    requireRole('BIDDER'),
    verifyCsrf,
    validateRequest({ params: registrationParamsSchema }),
    createRegistrationController(checkEligibility),
  );

  return router;
}
