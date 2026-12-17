// Checks the actual installed Zod schemas without starting the server or
// accessing PostgreSQL. If the staff/status wire names differ between backend
// revisions, writes a small static frontend-only mapping after validation.
import { writeFileSync } from 'node:fs';
import * as users from '../../backend/src/modules/users/users.schema.js';
import * as storageSites from '../../backend/src/modules/storage-sites/storage-sites.schema.js';
import * as governmentBodies from '../../backend/src/modules/government-bodies/government-bodies.schema.js';

let failed = false;
function accepts(schema, body) {
  if (typeof schema?.safeParse !== 'function') return false;
  const result = schema.safeParse(body);
  return (
    result.success &&
    Object.entries(body).every(
      ([key, value]) =>
        Object.hasOwn(result.data, key) && result.data[key] === value,
    )
  );
}
function check(label, schema, body) {
  if (!schema || typeof schema.safeParse !== 'function') {
    failed = true;
    console.error('FAIL:', label, 'schema export not found');
    return;
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    failed = true;
    console.error(
      'FAIL:',
      label,
      JSON.stringify(
        result.error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      ),
    );
  } else if (
    !Object.keys(body).every((key) => Object.hasOwn(result.data, key))
  ) {
    failed = true;
    console.error('FAIL:', label, 'schema dropped a submitted field');
  } else console.log('PASS:', label);
}
function findSchema(module, kind) {
  return (
    Object.entries(module).find(
      ([name, value]) =>
        new RegExp(
          '^' + kind + '(StorageSite|GovernmentBody)(Body)?Schema$',
          'i',
        ).test(name) && typeof value?.safeParse === 'function',
    )?.[1] ??
    Object.entries(module).find(
      ([name, value]) =>
        new RegExp('^' + kind, 'i').test(name) &&
        /schema$/i.test(name) &&
        !/(params|query)/i.test(name) &&
        typeof value?.safeParse === 'function',
    )?.[1]
  );
}

const staff = {
  fname: 'Test',
  lname: 'Staff',
  nationalId: '28501011234567',
  department: 'Administration',
  email: 'sample-staff@example.test',
  username: 'sample_staff',
  password: 'Unique local sample Passphrase 2026!',
};
const initialStaff = { ...staff, minit: null };
const nullable =
  users.createAdminBodySchema?.safeParse(initialStaff).success &&
  users.createSellerBodySchema?.safeParse({
    ...initialStaff,
    employeeCode: 'EMP-002',
  }).success;
const sample = nullable ? initialStaff : staff;
check('create admin', users.createAdminBodySchema, sample);
check('create seller', users.createSellerBodySchema, {
  ...sample,
  employeeCode: 'EMP-002',
});

const statusValues = ['SUSPENDED', 'BANNED', 'ACTIVE'];
const statusField = [
  'accountStatus',
  'newStatus',
  'newAccountStatus',
  'status',
  'targetStatus',
].find((key) =>
  statusValues.every((value) =>
    accepts(users.updateUserStatusBodySchema, {
      [key]: value,
      reason: 'Review',
    }),
  ),
);
if (statusField)
  for (const value of statusValues)
    check('account ' + value, users.updateUserStatusBodySchema, {
      [statusField]: value,
      reason: 'Review',
    });
else {
  failed = true;
  console.error(
    'FAIL: No supported account-status field passed the actual schema. Inspect updateUserStatusBodySchema.',
  );
}

const choices = [
  'action',
  'decision',
  'verificationStatus',
  'newStatus',
  'newVerificationStatus',
  'status',
].flatMap((key) => [
  { key, approve: 'APPROVE', reject: 'REJECT' },
  { key, approve: 'VERIFIED', reject: 'REJECTED' },
]);
const verification = choices.find(
  (choice) =>
    accepts(users.updateBidderVerificationBodySchema, {
      [choice.key]: choice.approve,
    }) &&
    accepts(users.updateBidderVerificationBodySchema, {
      [choice.key]: choice.reject,
      reason: 'Missing documents',
    }),
);
if (verification) {
  check('approve verification', users.updateBidderVerificationBodySchema, {
    [verification.key]: verification.approve,
  });
  check('reject verification', users.updateBidderVerificationBodySchema, {
    [verification.key]: verification.reject,
    reason: 'Missing documents',
  });
} else {
  failed = true;
  console.error(
    'FAIL: No supported verification field passed the actual schema. Inspect updateBidderVerificationBodySchema.',
  );
}
check('create storage site', findSchema(storageSites, 'create'), {
  yardName: 'Fixture yard',
  location: 'Cairo',
});
check('update storage site', findSchema(storageSites, 'update'), {
  yardName: 'Fixture yard',
  location: 'Giza',
});
check('create government body', findSchema(governmentBodies, 'create'), {
  bodyName: 'Fixture authority',
  contactInformation: null,
});
check(
  'clear government contact information',
  findSchema(governmentBodies, 'update'),
  { bodyName: 'Fixture authority', contactInformation: null },
);

if (failed) {
  console.error(
    'Backend schema mismatch. No mapping has been written; review the reported fields before testing write operations.',
  );
  process.exitCode = 1;
} else {
  const mapping = {
    statusField,
    verificationField: verification.key,
    approveValue: verification.approve,
    rejectValue: verification.reject,
    emptyMiddleInitial: nullable ? 'null' : 'omit',
  };
  const text =
    '// Static wire field names checked against the installed backend schemas.\nexport const ADMIN_USER_CONTRACT = Object.freeze(' +
    JSON.stringify(mapping, null, 2) +
    ');\n';
  writeFileSync(
    new URL('../src/api/adminUserWireFields.js', import.meta.url),
    text,
    'utf8',
  );
  console.log(
    'PASS: all 11 mutation examples matched. Frontend field mapping:',
    mapping,
  );
}
