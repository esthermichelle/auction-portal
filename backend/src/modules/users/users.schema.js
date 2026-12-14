import { z } from 'zod';
import { idField } from '../../utils/common.schema.js';
import {
  emailField,
  middleInitialField,
  nationalIdField,
  newPasswordField,
  personNameField,
  usernameField,
} from '../auth/auth.schema.js';

const departmentField = z.string().trim().min(1).max(150);
const employeeCodeField = z.string().trim().min(1).max(50);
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

// TODO: Add listUsersQuerySchema for GET /api/users once directory filters are confirmed with the frontend team.
