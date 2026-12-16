import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidFutureDate(dateStr) {
  if (!ISO_DATE_REGEX.test(dateStr)) {
    return false;
  }

  // Round-trip via UTC components to reject impossible dates (e.g. 2030-02-30)
  // that JS Date would otherwise silently roll forward into March.
  const [year, month, day] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const isRealCalendarDate =
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day;

  if (!isRealCalendarDate) {
    return false;
  }

  const todayUtc = new Date().toISOString().slice(0, 10);
  return dateStr > todayUtc;
}

//exported the fields for teh create-admin script
export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());
export const usernameField = z.string().trim().min(3).max(50);
// Never trim passwords: whitespace is allowed and preserved verbatim.
export const newPasswordField = z.string().min(12).max(128);
export const existingPasswordField = z.string().min(1).max(128);
export const personNameField = z.string().trim().min(1).max(100);
export const middleInitialField = z
  .string()
  .trim()
  .max(10)
  .nullish()
  .transform((value) => (value === '' || value === undefined ? null : value));
export const nationalIdField = z
  .string()
  .regex(/^\d{14}$/, 'National ID must be exactly 14 digits');
export const companyNameField = z.string().trim().min(1).max(200);
export const commercialRegisterNoField = z.string().trim().min(1).max(50);
export const taxRegisterNoField = z.string().trim().min(1).max(50);
export const taxCardExpiryDateField = z
  .string()
  .refine(
    isValidFutureDate,
    'Tax card expiry date must be a valid future YYYY-MM-DD date',
  );

const individualRegisterSchema = z
  .object({
    email: emailField,
    username: usernameField,
    password: newPasswordField,
    bidderType: z.literal('INDIVIDUAL'),
    fname: personNameField,
    minit: middleInitialField,
    lname: personNameField,
    nationalId: nationalIdField,
  })
  .strict();

const dealerRegisterSchema = z
  .object({
    email: emailField,
    username: usernameField,
    password: newPasswordField,
    bidderType: z.literal('DEALER'),
    companyName: companyNameField,
    commercialRegisterNo: commercialRegisterNoField,
    taxRegisterNo: taxRegisterNoField,
    taxCardExpiryDate: taxCardExpiryDateField,
  })
  .strict();

export const registerBodySchema = z.discriminatedUnion('bidderType', [
  individualRegisterSchema,
  dealerRegisterSchema,
]);

export const loginBodySchema = z
  .object({
    email: emailField,
    password: existingPasswordField,
  })
  .strict();

export const changePasswordBodySchema = z
  .object({
    currentPassword: existingPasswordField,
    newPassword: newPasswordField,
  })
  .strict();
