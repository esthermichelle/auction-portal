import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as reportsController from './reports.controller.js';
import {
  bidderActivityQuerySchema,
  inventoryByStorageSiteQuerySchema,
  managerialReportQuerySchema,
  sellerPerformanceQuerySchema,
  sessionsPerformanceQuerySchema,
} from './reports.schema.js';

// Mounted at /api/reports
export const reportsRouter = Router();

reportsRouter.use(authenticate, requireRole(USER_ROLES.ADMIN));

reportsRouter.get(
  '/managerial',
  validateRequest({ query: managerialReportQuerySchema }),
  reportsController.getManagerialReport,
);

reportsRouter.get(
  '/detailed/sessions-performance',
  validateRequest({ query: sessionsPerformanceQuerySchema }),
  reportsController.getSessionsPerformanceReport,
);

reportsRouter.get(
  '/detailed/inventory-by-storage-site',
  validateRequest({ query: inventoryByStorageSiteQuerySchema }),
  reportsController.getInventoryByStorageSiteReport,
);

reportsRouter.get(
  '/detailed/bidder-activity',
  validateRequest({ query: bidderActivityQuerySchema }),
  reportsController.getBidderActivityReport,
);

reportsRouter.get(
  '/detailed/seller-performance',
  validateRequest({ query: sellerPerformanceQuerySchema }),
  reportsController.getSellerPerformanceReport,
);
