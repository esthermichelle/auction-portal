import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as storageSitesController from './storage-sites.controller.js';
import {
  createStorageSiteBodySchema,
  listStorageSitesQuerySchema,
  updateStorageSiteBodySchema,
  yardIdParamsSchema,
} from './storage-sites.schema.js';

// /api/storage-sites
export const storageSitesRouter = Router();

storageSitesRouter.get(
  '/',
  validateRequest({ query: listStorageSitesQuerySchema }),
  storageSitesController.listStorageSites,
);

storageSitesRouter.get(
  '/:yardId',
  validateRequest({ params: yardIdParamsSchema }),
  storageSitesController.getStorageSiteById,
);

storageSitesRouter.post(
  '/',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({ body: createStorageSiteBodySchema }),
  storageSitesController.createStorageSite,
);

storageSitesRouter.patch(
  '/:yardId',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({
    params: yardIdParamsSchema,
    body: updateStorageSiteBodySchema,
  }),
  storageSitesController.updateStorageSite,
);

storageSitesRouter.delete(
  '/:yardId',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({ params: yardIdParamsSchema }),
  storageSitesController.deleteStorageSite,
);
