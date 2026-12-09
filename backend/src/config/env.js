require('dotenv').config();
module.exports = {
  port: process.env.PORT || 4000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET || 'dev-secret',
  approvalTimeoutDays: Number(process.env.APPROVAL_TIMEOUT_DAYS || 3),
  paymentDeadlineDays: Number(process.env.PAYMENT_DEADLINE_DAYS || 7),
};
