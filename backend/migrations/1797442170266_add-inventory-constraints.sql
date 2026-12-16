-- Up Migration

-- 1. Constrain item.item_status to its documented lifecycle states.
-- Phase 2 items stay IN_YARD; Phase 5 RELEASE_PASS issuance transitions them to RELEASED.
ALTER TABLE item
  ADD CONSTRAINT ck_item_item_status
    CHECK (item_status IN ('IN_YARD', 'RELEASED'));

-- 2. Enforce case-insensitive uniqueness on vehicle chassis numbers.
-- Matches uq_users_email_lower and prevents entering the same vehicle twice.
CREATE UNIQUE INDEX uq_car_chassis_number_lower
  ON car (LOWER(chassis_number));

-- Down Migration

DROP INDEX IF EXISTS uq_car_chassis_number_lower;

ALTER TABLE item
  DROP CONSTRAINT IF EXISTS ck_item_item_status;
