import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as auditController from './audit.controller.js';
import {
  auditLogIdParamsSchema,
  listAuditLogsQuerySchema,
} from './audit.schema.js';

// api/audit-logs
export const auditRouter = Router();

auditRouter.use(authenticate, requireRole('ADMIN'));

//full audit log => actions of admins/ system on users/ sessions
auditRouter.get(
  '/',
  validateRequest({ query: listAuditLogsQuerySchema }), //assigns req.validated.query
  auditController.listAuditLogs,
);

auditRouter.get(
  '/:logId',
  validateRequest({ params: auditLogIdParamsSchema }),
  auditController.getAuditLogById,
);
