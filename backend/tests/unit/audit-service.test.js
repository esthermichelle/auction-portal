import { describe, expect, it, vi } from 'vitest';
import {
  AUDIT_ACTOR_TYPES,
  SESSION_AUDIT_ACTIONS,
  USER_AUDIT_ACTIONS,
} from '../../src/config/constants.js';
import { pool } from '../../src/db/pool.js';
import {
  auditLogIdParamsSchema,
  listAuditLogsQuerySchema,
} from '../../src/modules/audit/audit.schema.js';
import {
  insertSessionAuditLog,
  insertUserAuditLog,
} from '../../src/modules/audit/audit.service.js';

describe('audit module unit guards & schemas', () => {
  describe('transactional audit writer invariants', () => {
    const fakeClient = { query: vi.fn() };

    it('rejects missing client or passing pool directly to insertUserAuditLog and insertSessionAuditLog', async () => {
      const userEntry = {
        actorType: AUDIT_ACTOR_TYPES.ADMIN,
        actionType: USER_AUDIT_ACTIONS.BAN_USER,
        adminId: '1',
        targetUserId: '2',
        previousAccountStatus: 'ACTIVE',
        newAccountStatus: 'BANNED',
      };
      const sessionEntry = {
        actorType: AUDIT_ACTOR_TYPES.SYSTEM,
        actionType: SESSION_AUDIT_ACTIONS.OPEN_SESSION,
        sessionId: '10',
        previousSessionStatus: 'SCHEDULED',
        newSessionStatus: 'LIVE',
      };

      await expect(insertUserAuditLog(userEntry)).rejects.toThrow(TypeError);
      await expect(insertUserAuditLog(userEntry, pool)).rejects.toThrow(
        TypeError,
      );
      await expect(insertSessionAuditLog(sessionEntry)).rejects.toThrow(
        TypeError,
      );
      await expect(insertSessionAuditLog(sessionEntry, pool)).rejects.toThrow(
        TypeError,
      );
    });

    it('enforces ADMIN vs SYSTEM actor/adminId invariants and valid action types', async () => {
      await expect(
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: USER_AUDIT_ACTIONS.BAN_USER,
            adminId: null,
            targetUserId: '2',
          },
          fakeClient,
        ),
      ).rejects.toThrow(TypeError);

      await expect(
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.SYSTEM,
            actionType: USER_AUDIT_ACTIONS.AUTO_DEFAULT_BIDDER,
            adminId: '1',
            targetUserId: '2',
          },
          fakeClient,
        ),
      ).rejects.toThrow(TypeError);

      await expect(
        insertUserAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: SESSION_AUDIT_ACTIONS.APPROVE_SESSION,
            adminId: '1',
            targetUserId: '2',
          },
          fakeClient,
        ),
      ).rejects.toThrow(TypeError);

      await expect(
        insertSessionAuditLog(
          {
            actorType: AUDIT_ACTOR_TYPES.ADMIN,
            actionType: USER_AUDIT_ACTIONS.BAN_USER,
            adminId: '1',
            sessionId: '5',
          },
          fakeClient,
        ),
      ).rejects.toThrow(TypeError);

      expect(fakeClient.query).not.toHaveBeenCalled();
    });
  });

  describe('audit request schemas', () => {
    it('parses valid listAuditLogsQuerySchema filters and defaults', () => {
      const parsed = listAuditLogsQuerySchema.parse({
        logType: 'USER',
        actorType: 'ADMIN',
        actionType: 'SUSPEND_USER',
        adminId: '1',
        targetUserId: '42',
        from: '2026-01-01T00:00:00Z',
        to: '2026-12-31T23:59:59Z',
        page: '2',
        limit: '50',
      });

      expect(parsed).toEqual({
        logType: 'USER',
        actorType: 'ADMIN',
        actionType: 'SUSPEND_USER',
        adminId: '1',
        targetUserId: '42',
        from: '2026-01-01T00:00:00Z',
        to: '2026-12-31T23:59:59Z',
        page: 2,
        limit: 50,
      });
    });

    it('rejects inverted from/to ranges, unknown filters, and invalid IDs', () => {
      expect(
        listAuditLogsQuerySchema.safeParse({
          from: '2026-06-02T00:00:00Z',
          to: '2026-06-01T00:00:00Z',
        }).success,
      ).toBe(false);

      expect(
        listAuditLogsQuerySchema.safeParse({ unknownFilter: 'x' }).success,
      ).toBe(false);

      expect(
        listAuditLogsQuerySchema.safeParse({ actionType: 'MADE_UP_ACTION' })
          .success,
      ).toBe(false);

      expect(auditLogIdParamsSchema.safeParse({ logId: '0' }).success).toBe(
        false,
      );
      expect(auditLogIdParamsSchema.safeParse({ logId: '15' }).success).toBe(
        true,
      );
    });
  });
});
