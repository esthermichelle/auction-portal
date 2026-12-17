import { Router } from 'express';
import { USER_ROLES } from '../../config/constants.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireActiveAccount } from '../../middlewares/requireActiveAccount.js';
import { requireRole } from '../../middlewares/requireRole.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { verifyCsrf } from '../../middlewares/verifyCsrf.js';
import * as controller from './payments.controller.js';
import {
  listMyPaymentsQuerySchema,
  paymentParamsSchema,
  refundDepositBodySchema,
  refundParticipationParamsSchema,
} from './payments.schema.js';

// Mounted at /api because endpoints span /users/me/payments, /payments, and /sessions.
export const paymentsRouter = Router();

paymentsRouter.get(
  '/users/me/payments',
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  validateRequest({ query: listMyPaymentsQuerySchema }),
  controller.getMyPayments,
);

paymentsRouter.get(
  '/payments/:paymentId',
  authenticate,
  requireRole(USER_ROLES.BIDDER, USER_ROLES.ADMIN),
  validateRequest({ params: paymentParamsSchema }),
  controller.getPaymentDetails,
);

// Deliberately omits requireVerifiedBidder so a Dealer whose tax card expires
// after winning a lot can still settle their installment before due_date.
paymentsRouter.post(
  '/payments/:paymentId/pay',
  authenticate,
  requireRole(USER_ROLES.BIDDER),
  requireActiveAccount,
  verifyCsrf,
  validateRequest({ params: paymentParamsSchema }),
  controller.payInstallment,
);

paymentsRouter.post(
  '/sessions/:sessionId/participations/:bidderId/refund',
  authenticate,
  requireRole(USER_ROLES.ADMIN),
  verifyCsrf,
  validateRequest({
    params: refundParticipationParamsSchema,
    body: refundDepositBodySchema,
  }),
  controller.refundParticipationDeposit,
);
