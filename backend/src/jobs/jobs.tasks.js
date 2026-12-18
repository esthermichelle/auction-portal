import { AppError } from '../errors/AppError.js';
import { deleteExpiredSessions } from '../modules/auth/auth.repository.js';
import { processOverduePayment } from '../modules/payments/payments.service.js';
import {
  closeSession,
  openDueSessions,
} from '../modules/sessions/sessions.service.js';
import { expireDealerTaxCard } from '../modules/users/users.service.js';
import * as jobsRepository from './jobs.repository.js';

// Rows handled per task per pass; anything left over is picked up next pass.
export const BATCH_SIZE = 50;

/**
 * Runs `handle` once per id, each in its own transaction (inside the service),
 * so one failing row never rolls back or blocks the others. A 404/409 means
 * another instance or user got there first, so it counts as skipped.
 */
async function runForEach(ids, handle, logger) {
  const result = { processed: 0, skipped: 0, failed: 0 };
  for (const id of ids) {
    try {
      const outcome = await handle(id);
      if (outcome === false) {
        result.skipped += 1;
      } else {
        result.processed += 1;
      }
    } catch (err) {
      if (err instanceof AppError && [404, 409].includes(err.statusCode)) {
        result.skipped += 1;
      } else {
        result.failed += 1;
        logger.error(`[jobs] row ${id} failed:`, err);
      }
    }
  }
  return result;
}

// Order matters: open before close, so a session whose window already passed
// while SCHEDULED is opened and closed in the same pass.
export const jobTasks = Object.freeze([
  {
    name: 'open-due-sessions',
    run: async () => ({ processed: (await openDueSessions()).length }),
  },
  {
    name: 'close-ended-sessions',
    run: async ({ logger }) =>
      runForEach(
        await jobsRepository.findEndedLiveSessionIds(BATCH_SIZE),
        (sessionId) => closeSession(sessionId),
        logger,
      ),
  },
  {
    name: 'process-overdue-payments',
    run: async ({ logger }) =>
      runForEach(
        await jobsRepository.findOverdueInstallmentIds(BATCH_SIZE),
        async (paymentId) => (await processOverduePayment(paymentId)).processed,
        logger,
      ),
  },
  {
    name: 'expire-dealer-tax-cards',
    run: async ({ logger }) =>
      runForEach(
        await jobsRepository.findExpiredVerifiedDealerIds(BATCH_SIZE),
        async (userId) => (await expireDealerTaxCard(userId)).expired,
        logger,
      ),
  },
  {
    name: 'delete-expired-login-sessions',
    run: async ({ config }) => ({
      processed: await deleteExpiredSessions(config.sessionIdleTimeoutMinutes),
    }),
  },
]);
