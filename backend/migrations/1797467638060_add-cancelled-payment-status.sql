-- Up Migration

-- Adds 'CANCELLED' to payment.payment_status so un-due PENDING installments on
-- defaulted listings (and cascaded same-session defaults) are preserved in the
-- ledger without re-triggering overdue default processing.
-- Replaces the original auto-named inline CHECK with an explicit constraint name.

ALTER TABLE payment
  DROP CONSTRAINT payment_payment_status_check,
  ADD CONSTRAINT ck_payment_payment_status
    CHECK (
      payment_status IN ('PENDING', 'PAID', 'OVERDUE', 'FORFEITED', 'CANCELLED')
    );

-- Down Migration

-- Restores the original auto-named CHECK. This intentionally fails with a CHECK
-- violation (23514) while any payment row still references 'CANCELLED'.

ALTER TABLE payment
  DROP CONSTRAINT ck_payment_payment_status,
  ADD CONSTRAINT payment_payment_status_check
    CHECK (payment_status IN ('PENDING', 'PAID', 'OVERDUE', 'FORFEITED'));
