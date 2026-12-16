import { z } from 'zod';
import {
  BIDDER_TYPES,
  USER_ACCOUNT_STATUSES,
  VERIFICATION_STATUSES,
} from '../../config/constants.js';
import { idField } from '../../utils/common.schema.js';
import {
  commercialRegisterNoField,
  companyNameField,
  emailField,
  middleInitialField,
  nationalIdField,
  newPasswordField,
  personNameField,
  taxCardExpiryDateField,
  taxRegisterNoField,
  usernameField,
} from '../auth/auth.schema.js';

const departmentField = z.string().trim().min(1).max(150);
const employeeCodeField = z.string().trim().min(1).max(50);
const requiredReasonField = z
  .string()
  .trim()
  .min(1, 'Reason is required')
  .max(500);
const optionalReasonField = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((value) => (value === '' || value === undefined ? null : value));

const staffAccountFields = {
  email: emailField,
  username: usernameField,
  password: newPasswordField,
  fname: personNameField,
  minit: middleInitialField,
  lname: personNameField,
  nationalId: nationalIdField,
  department: departmentField,
  reason: optionalReasonField,
};

export const userIdParamsSchema = z
  .object({
    userId: idField,
  })
  .strict();

export const createAdminBodySchema = z.object(staffAccountFields).strict();

export const createSellerBodySchema = z
  .object({
    ...staffAccountFields,
    employeeCode: employeeCodeField,
  })
  .strict();

// admin can't make it DEFAULTED
export const updateUserStatusBodySchema = z
  .object({
    accountStatus: z.enum([
      USER_ACCOUNT_STATUSES.ACTIVE,
      USER_ACCOUNT_STATUSES.SUSPENDED,
      USER_ACCOUNT_STATUSES.BANNED,
    ]),
    reason: requiredReasonField,
  })
  .strict();

export const updateBidderVerificationBodySchema = z
  .object({
    verificationStatus: z.enum([
      VERIFICATION_STATUSES.VERIFIED,
      VERIFICATION_STATUSES.REJECTED,
    ]),
    reason: optionalReasonField,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.verificationStatus === VERIFICATION_STATUSES.REJECTED &&
      !data.reason
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Reason is required when rejecting bidder verification',
      });
    }
  });

const resubmitIndividualSchema = z
  .object({
    bidderType: z.literal(BIDDER_TYPES.INDIVIDUAL),
    fname: personNameField,
    minit: middleInitialField,
    lname: personNameField,
    nationalId: nationalIdField,
  })
  .strict();

const resubmitDealerSchema = z
  .object({
    bidderType: z.literal(BIDDER_TYPES.DEALER),
    companyName: companyNameField,
    commercialRegisterNo: commercialRegisterNoField,
    taxRegisterNo: taxRegisterNoField,
    taxCardExpiryDate: taxCardExpiryDateField,
  })
  .strict();

export const resubmitVerificationBodySchema = z.discriminatedUnion(
  'bidderType',
  [resubmitIndividualSchema, resubmitDealerSchema],
);

// TODO: Add listUsersQuerySchema for GET /api/users once directory filters are confirmed with the frontend team.
