import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as reportsController from './reports.controller.js';
import { managerialReportQuerySchema } from './reports.schema.js';

// Mounted at /api/reports
export const reportsRouter = Router();

reportsRouter.use(authenticate, requireRole(USER_ROLES.ADMIN));

reportsRouter.get(
  '/managerial',
  validateRequest({ query: managerialReportQuerySchema }),
  reportsController.getManagerialReport,
);
