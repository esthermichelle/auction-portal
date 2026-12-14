-- Up Migration

-- Adds 'DEFAULTED' (read-only account restriction set by the SYSTEM when a
-- winning Bidder misses an installment due_date) to every account_status CHECK.
-- The initial schema declared these CHECKs inline, so Postgres auto-named them;
-- replace them with explicitly named constraints that are easy to reference.

ALTER TABLE users
  DROP CONSTRAINT users_account_status_check,
  ADD CONSTRAINT ck_users_account_status
    CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED', 'DEFAULTED'));

ALTER TABLE user_log
  DROP CONSTRAINT user_log_previous_account_status_check,
  DROP CONSTRAINT user_log_new_account_status_check,
  ADD CONSTRAINT ck_user_log_previous_account_status
    CHECK (previous_account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED', 'DEFAULTED')),
  ADD CONSTRAINT ck_user_log_new_account_status
    CHECK (new_account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED', 'DEFAULTED'));

-- Down Migration

-- Restores the original auto-named CHECKs. This intentionally fails with a
-- CHECK violation (23514) while any users or user_log row still references
-- 'DEFAULTED': resolve those rows deliberately instead of letting a rollback
-- silently rewrite account history.

ALTER TABLE user_log
  DROP CONSTRAINT ck_user_log_previous_account_status,
  DROP CONSTRAINT ck_user_log_new_account_status,
  ADD CONSTRAINT user_log_previous_account_status_check
    CHECK (previous_account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED')),
  ADD CONSTRAINT user_log_new_account_status_check
    CHECK (new_account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED'));

ALTER TABLE users
  DROP CONSTRAINT ck_users_account_status,
  ADD CONSTRAINT users_account_status_check
    CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED'));
