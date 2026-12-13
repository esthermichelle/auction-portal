import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import * as controller from './audit.controller.js';

/** Mounted at `/api/admin` in app.js. Read-only, Admin only. */
export const auditRouter = Router();

auditRouter.get(
  '/audit-logs',
  authenticate,
  requireRole('ADMIN'),
  validateRequest({
    query: z.object({
      admin_id: z.coerce.number().int().positive().optional(),
      action_type: z.string().min(1).optional(),
      from: z.iso.datetime({ offset: true }).optional(),
      to: z.iso.datetime({ offset: true }).optional(),
      subtype: z.string().min(1).optional(),
      limit: z.coerce.number().int().min(1).optional(),
      offset: z.coerce.number().int().min(0).optional(),
    }),
  }),
  controller.listAuditLogs,
);

auditRouter.get(
  '/audit-logs/:id',
  authenticate,
  requireRole('ADMIN'),
  validateRequest({
    params: z.object({
      id: z.coerce.number().int().positive(),
    }),
  }),
  controller.getAuditLog,
);
