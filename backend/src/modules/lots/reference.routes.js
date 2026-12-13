import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as controller from './reference.controller.js';

const idParams = z.object({
  id: z.coerce.number().int().positive(),
});

/** Mounted at `/api` in app.js; defines the reference-data paths. */
export const referenceRouter = Router();

referenceRouter.get(
  '/storage-sites',
  authenticate,
  controller.listStorageSites,
);
referenceRouter.post(
  '/storage-sites',
  authenticate,
  requireRole('ADMIN'),
  controller.createStorageSite,
);
referenceRouter.patch(
  '/storage-sites/:id',
  authenticate,
  requireRole('ADMIN'),
  validateRequest({ params: idParams }),
  controller.updateStorageSite,
);

referenceRouter.get(
  '/government-bodies',
  authenticate,
  controller.listGovernmentBodies,
);
referenceRouter.post(
  '/government-bodies',
  authenticate,
  requireRole('ADMIN'),
  controller.createGovernmentBody,
);
referenceRouter.patch(
  '/government-bodies/:id',
  authenticate,
  requireRole('ADMIN'),
  validateRequest({ params: idParams }),
  controller.updateGovernmentBody,
);
