import { describe, expect, it } from 'vitest';
import {
  createAdminBodySchema,
  createSellerBodySchema,
  listUsersQuerySchema,
  resubmitVerificationBodySchema,
  updateBidderVerificationBodySchema,
  updateUserStatusBodySchema,
  userIdParamsSchema,
} from '../../src/modules/users/users.schema.js';

function validAdminInput(overrides = {}) {
  return {
    email: '  New.Admin@Gov.Eg  ',
    username: '  new_admin  ',
    password: '  Strong Passphrase With Spaces 2026!  ',
    fname: '  Salma  ',
    minit: '  ',
    lname: '  Mahmoud  ',
    nationalId: '29501011234567',
    department: '  Auctions Oversight  ',
    ...overrides,
  };
}

describe('users.schema', () => {
  describe('userIdParamsSchema', () => {
    it('accepts a positive integer string ID and rejects invalid or extra params', () => {
      expect(userIdParamsSchema.parse({ userId: '42' })).toEqual({
        userId: '42',
      });
      expect(userIdParamsSchema.safeParse({ userId: '0' }).success).toBe(false);
      expect(userIdParamsSchema.safeParse({ userId: 'me' }).success).toBe(
        false,
      );
      expect(
        userIdParamsSchema.safeParse({ userId: '42', extra: '1' }).success,
      ).toBe(false);
    });
  });

  describe('createAdminBodySchema', () => {
    it('normalizes trimmed fields, preserves password whitespace, and converts blank minit/reason to null', () => {
      const parsed = createAdminBodySchema.parse(
        validAdminInput({ reason: '   ' }),
      );

      expect(parsed).toEqual({
        email: 'new.admin@gov.eg',
        username: 'new_admin',
        password: '  Strong Passphrase With Spaces 2026!  ',
        fname: 'Salma',
        minit: null,
        lname: 'Mahmoud',
        nationalId: '29501011234567',
        department: 'Auctions Oversight',
        reason: null,
      });
    });

    it('rejects unknown fields, short passwords, and malformed National IDs', () => {
      expect(
        createAdminBodySchema.safeParse(
          validAdminInput({ userRole: 'ADMIN', accountStatus: 'ACTIVE' }),
        ).success,
      ).toBe(false);

      expect(
        createAdminBodySchema.safeParse(validAdminInput({ password: 'short' }))
          .success,
      ).toBe(false);

      expect(
        createAdminBodySchema.safeParse(
          validAdminInput({ nationalId: '12345' }),
        ).success,
      ).toBe(false);
    });
  });

  describe('createSellerBodySchema', () => {
    it('requires employeeCode and rejects unknown fields', () => {
      const parsed = createSellerBodySchema.parse({
        ...validAdminInput(),
        employeeCode: '  EMP-2026-09  ',
        reason: 'Onboarded for Alexandria port auctions',
      });

      expect(parsed.employeeCode).toBe('EMP-2026-09');
      expect(parsed.reason).toBe('Onboarded for Alexandria port auctions');

      expect(createSellerBodySchema.safeParse(validAdminInput()).success).toBe(
        false,
      );

      expect(
        createSellerBodySchema.safeParse({
          ...validAdminInput(),
          employeeCode: 'EMP-1',
          userRole: 'SELLER',
        }).success,
      ).toBe(false);
    });
  });

  describe('updateUserStatusBodySchema', () => {
    it('accepts ACTIVE, SUSPENDED, and BANNED with a non-empty reason', () => {
      expect(
        updateUserStatusBodySchema.parse({
          accountStatus: 'SUSPENDED',
          reason: '  Pending compliance investigation  ',
        }),
      ).toEqual({
        accountStatus: 'SUSPENDED',
        reason: 'Pending compliance investigation',
      });
    });

    it('rejects DEFAULTED, missing/blank reason, and unknown fields', () => {
      expect(
        updateUserStatusBodySchema.safeParse({
          accountStatus: 'DEFAULTED',
          reason: 'Manual default attempt',
        }).success,
      ).toBe(false);

      expect(
        updateUserStatusBodySchema.safeParse({
          accountStatus: 'ACTIVE',
          reason: '   ',
        }).success,
      ).toBe(false);

      expect(
        updateUserStatusBodySchema.safeParse({
          accountStatus: 'BANNED',
        }).success,
      ).toBe(false);

      expect(
        updateUserStatusBodySchema.safeParse({
          accountStatus: 'SUSPENDED',
          reason: 'Valid reason',
          extra: true,
        }).success,
      ).toBe(false);
    });
  });

  describe('updateBidderVerificationBodySchema', () => {
    it('accepts VERIFIED with optional reason and REJECTED with required reason', () => {
      expect(
        updateBidderVerificationBodySchema.parse({
          verificationStatus: 'VERIFIED',
          reason: '   ',
        }),
      ).toEqual({
        verificationStatus: 'VERIFIED',
        reason: null,
      });

      expect(
        updateBidderVerificationBodySchema.parse({
          verificationStatus: 'REJECTED',
          reason: '  National ID number does not match  ',
        }),
      ).toEqual({
        verificationStatus: 'REJECTED',
        reason: 'National ID number does not match',
      });
    });

    it('rejects REJECTED without a reason, invalid statuses, and unknown fields', () => {
      expect(
        updateBidderVerificationBodySchema.safeParse({
          verificationStatus: 'REJECTED',
        }).success,
      ).toBe(false);

      expect(
        updateBidderVerificationBodySchema.safeParse({
          verificationStatus: 'REJECTED',
          reason: '   ',
        }).success,
      ).toBe(false);

      expect(
        updateBidderVerificationBodySchema.safeParse({
          verificationStatus: 'EXPIRED',
        }).success,
      ).toBe(false);

      expect(
        updateBidderVerificationBodySchema.safeParse({
          verificationStatus: 'VERIFIED',
          extra: 'no',
        }).success,
      ).toBe(false);
    });
  });

  describe('resubmitVerificationBodySchema', () => {
    it('validates INDIVIDUAL and DEALER payloads strictly', () => {
      const individual = resubmitVerificationBodySchema.parse({
        bidderType: 'INDIVIDUAL',
        fname: '  Omar ',
        minit: '  ',
        lname: '  Khaled ',
        nationalId: '29501011234567',
      });
      expect(individual).toEqual({
        bidderType: 'INDIVIDUAL',
        fname: 'Omar',
        minit: null,
        lname: 'Khaled',
        nationalId: '29501011234567',
      });

      const dealer = resubmitVerificationBodySchema.parse({
        bidderType: 'DEALER',
        companyName: '  Cairo Fleet Trading  ',
        commercialRegisterNo: '  CR-2030-01 ',
        taxRegisterNo: '  TR-2030-01 ',
        taxCardExpiryDate: '2030-12-31',
      });
      expect(dealer).toEqual({
        bidderType: 'DEALER',
        companyName: 'Cairo Fleet Trading',
        commercialRegisterNo: 'CR-2030-01',
        taxRegisterNo: 'TR-2030-01',
        taxCardExpiryDate: '2030-12-31',
      });

      // Past date rejected
      expect(
        resubmitVerificationBodySchema.safeParse({
          bidderType: 'DEALER',
          companyName: 'Cairo Fleet Trading',
          commercialRegisterNo: 'CR-2030-01',
          taxRegisterNo: 'TR-2030-01',
          taxCardExpiryDate: '2020-01-01',
        }).success,
      ).toBe(false);

      // Mass assignment rejected
      expect(
        resubmitVerificationBodySchema.safeParse({
          bidderType: 'INDIVIDUAL',
          fname: 'Omar',
          lname: 'Khaled',
          nationalId: '29501011234567',
          verificationStatus: 'VERIFIED',
        }).success,
      ).toBe(false);
    });
  });

  describe('listUsersQuerySchema', () => {
    it('applies pagination defaults, trims search, and converts blank search to undefined', () => {
      expect(listUsersQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
      });

      expect(
        listUsersQuerySchema.parse({
          page: '2',
          limit: '50',
          userRole: 'BIDDER',
          accountStatus: 'DEFAULTED',
          verificationStatus: 'EXPIRED',
          bidderType: 'DEALER',
          search: '  Nile Motors  ',
        }),
      ).toEqual({
        page: 2,
        limit: 50,
        userRole: 'BIDDER',
        accountStatus: 'DEFAULTED',
        verificationStatus: 'EXPIRED',
        bidderType: 'DEALER',
        search: 'Nile Motors',
      });

      expect(listUsersQuerySchema.parse({ search: '   ' })).toEqual({
        page: 1,
        limit: 20,
        search: undefined,
      });

      expect(
        listUsersQuerySchema.parse({ search: 'a'.repeat(100) }).search,
      ).toHaveLength(100);
    });

    it('rejects invalid enums, search over 100 chars, invalid pagination, and unknown keys', () => {
      expect(
        listUsersQuerySchema.safeParse({ userRole: 'SUPERADMIN' }).success,
      ).toBe(false);
      expect(
        listUsersQuerySchema.safeParse({ accountStatus: 'DELETED' }).success,
      ).toBe(false);
      expect(
        listUsersQuerySchema.safeParse({ verificationStatus: 'APPROVED' })
          .success,
      ).toBe(false);
      expect(
        listUsersQuerySchema.safeParse({ bidderType: 'CORPORATE' }).success,
      ).toBe(false);
      expect(
        listUsersQuerySchema.safeParse({ search: 'a'.repeat(101) }).success,
      ).toBe(false);
      expect(listUsersQuerySchema.safeParse({ page: '0' }).success).toBe(false);
      expect(listUsersQuerySchema.safeParse({ limit: '101' }).success).toBe(
        false,
      );
      expect(listUsersQuerySchema.safeParse({ extra: 'nope' }).success).toBe(
        false,
      );
    });
  });
});
