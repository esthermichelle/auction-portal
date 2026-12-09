-- PostgreSQL 15+ migration: Egyptian Government Asset Auction Portal (Team 11)
-- Core schema from the ERD v5 + agreed settlement / default-recovery rules.
-- Run: psql "$DATABASE_URL" -f backend/migrations/001_init.sql
--
-- Business constants kept in the SERVICE layer (not here):
--   Seller approval timeout = 3 days  -> item_session.approval_due_at = win_date + 3 days
--   Winner payment deadline = 7 days  -> item_session.payment_deadline = approval_date + 7 days
BEGIN;

CREATE TYPE user_role       AS ENUM ('admin','seller','bidder');
CREATE TYPE account_status  AS ENUM ('active','suspended','flagged','pending');
CREATE TYPE verification_st AS ENUM ('unsubmitted','pending','approved','rejected');
CREATE TYPE item_type       AS ENUM ('car','scrap');
CREATE TYPE payment_type    AS ENUM ('deposit','item_payment');   -- item payments are single, full-price (no installments)

-- ---------- Users and specializations ----------
CREATE TABLE app_user (            -- "USER" is a reserved word in Postgres
  user_id        SERIAL PRIMARY KEY,
  username       VARCHAR(50)  NOT NULL UNIQUE,
  email          VARCHAR(255) NOT NULL UNIQUE,
  password_hash  VARCHAR(255) NOT NULL,       -- bcrypt hash, never the password
  role           user_role    NOT NULL,       -- disjoint + total specialization
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  account_status account_status NOT NULL DEFAULT 'active'
);

CREATE TABLE admin (
  user_id     INT PRIMARY KEY REFERENCES app_user(user_id) ON DELETE CASCADE,
  fname VARCHAR(50) NOT NULL, minit CHAR(1), lname VARCHAR(50) NOT NULL,
  national_id CHAR(14) NOT NULL UNIQUE,
  department  VARCHAR(100)
);
CREATE TABLE seller (
  user_id     INT PRIMARY KEY REFERENCES app_user(user_id) ON DELETE CASCADE,
  fname VARCHAR(50) NOT NULL, minit CHAR(1), lname VARCHAR(50) NOT NULL,
  national_id CHAR(14) NOT NULL UNIQUE,
  department  VARCHAR(100),
  employee_code VARCHAR(30) NOT NULL UNIQUE
);
CREATE TABLE bidder (
  user_id             INT PRIMARY KEY REFERENCES app_user(user_id) ON DELETE CASCADE,
  verification_status verification_st NOT NULL DEFAULT 'unsubmitted'
);
CREATE TABLE individual_bidder (
  user_id INT PRIMARY KEY REFERENCES bidder(user_id) ON DELETE CASCADE,
  fname VARCHAR(50) NOT NULL, minit CHAR(1), lname VARCHAR(50) NOT NULL,
  national_id CHAR(14) NOT NULL UNIQUE
);
CREATE TABLE dealer_bidder (
  user_id INT PRIMARY KEY REFERENCES bidder(user_id) ON DELETE CASCADE,
  company_name           VARCHAR(150) NOT NULL,
  commercial_register_no VARCHAR(30)  NOT NULL UNIQUE,
  tax_register_no        VARCHAR(30)  NOT NULL UNIQUE,
  tax_card_expiry_date   DATE         NOT NULL
);

-- ---------- Auction structure ----------
CREATE TABLE auction_session (
  session_id     SERIAL PRIMARY KEY,
  seller_id      INT NOT NULL REFERENCES seller(user_id),          -- PREPARES
  start_time     TIMESTAMPTZ NOT NULL,
  end_time       TIMESTAMPTZ NOT NULL,
  -- OPEN -> CLOSING -> SETTLED. SETTLED = winners picked + non-winners refunded
  -- (it does NOT wait for winners to pay).
  session_status VARCHAR(20) NOT NULL DEFAULT 'scheduled'
                 CHECK (session_status IN ('scheduled','open','closing','settled','cancelled')),
  deposit_amount NUMERIC(12,2) NOT NULL CHECK (deposit_amount >= 0),
  CHECK (end_time > start_time)
);
CREATE TABLE monitors (            -- M:N ADMIN <-> AUCTION_SESSION
  admin_id   INT REFERENCES admin(user_id),
  session_id INT REFERENCES auction_session(session_id) ON DELETE CASCADE,
  PRIMARY KEY (admin_id, session_id)
);
-- One row per bidder per session = ONE session deposit (not per item).
-- Create this row in the same transaction as the 'deposit' payment.
CREATE TABLE participates_in (     -- M:N BIDDER <-> AUCTION_SESSION
  bidder_id     INT REFERENCES bidder(user_id),
  session_id    INT REFERENCES auction_session(session_id),   -- no cascade: cancel, don't delete
  register_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- held      : deposit is being kept
  -- refunded  : returned to the bidder
  -- forfeited : confiscated (winner defaulted)
  -- applied   : used as credit on the winner's final payment
  -- A deposit is never both applied and forfeited (single column, single value).
  refund_status VARCHAR(20) NOT NULL DEFAULT 'held'
                CHECK (refund_status IN ('held','refunded','forfeited','applied')),
  PRIMARY KEY (bidder_id, session_id)
);

-- A deposit outcome is final: held -> refunded | forfeited | applied, never back.
CREATE FUNCTION trg_participates_refund_final() RETURNS trigger AS $$
BEGIN
  IF OLD.refund_status <> 'held' AND NEW.refund_status <> OLD.refund_status THEN
    RAISE EXCEPTION 'deposit already % and cannot change to %', OLD.refund_status, NEW.refund_status;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER participates_refund_final
  BEFORE UPDATE OF refund_status ON participates_in
  FOR EACH ROW EXECUTE FUNCTION trg_participates_refund_final();

CREATE TABLE storage_site (
  yard_id SERIAL PRIMARY KEY, yard_name VARCHAR(100) NOT NULL, location VARCHAR(200)
);
CREATE TABLE government_body (
  body_id SERIAL PRIMARY KEY, body_name VARCHAR(150) NOT NULL, contact_information VARCHAR(255)
);
-- item_status is item-level. Unsold / returned-to-fresh-auction are recorded on
-- item_session.outcome; the item itself goes back to 'available' so the Seller
-- can list it in a NEW session.
CREATE TABLE item (
  item_id     SERIAL PRIMARY KEY,
  item_type   item_type NOT NULL,                 -- disjoint + total
  description TEXT,
  photo_url   VARCHAR(500),
  item_status VARCHAR(20) NOT NULL DEFAULT 'available'
              CHECK (item_status IN ('available','listed','sold','withdrawn')),
  yard_id     INT NOT NULL REFERENCES storage_site(yard_id)       -- EXISTS_IN
);
CREATE TABLE car (
  item_id        INT PRIMARY KEY REFERENCES item(item_id) ON DELETE CASCADE,
  chassis_number VARCHAR(30) NOT NULL UNIQUE,
  engine_cc      INT CHECK (engine_cc > 0),
  condition      VARCHAR(50),
  body_id        INT NOT NULL REFERENCES government_body(body_id)  -- OWNS
);
CREATE TABLE scrap (
  item_id          INT PRIMARY KEY REFERENCES item(item_id) ON DELETE CASCADE,
  material_type    VARCHAR(50) NOT NULL,
  estimated_weight NUMERIC(12,2) CHECK (estimated_weight > 0)
);

-- ITEM_SESSION: weak entity, PK = (item_id, session_id). It also carries WINS and
-- APPROVES_WINNER, so one row = one listing = at most one win.
-- A fresh auction = a NEW row for the same item in a NEW session.
CREATE TABLE item_session (
  item_id           INT REFERENCES item(item_id),
  session_id        INT REFERENCES auction_session(session_id),   -- no cascade: cancel, don't delete
  starting_price    NUMERIC(14,2) NOT NULL CHECK (starting_price > 0),
  min_bid_increment NUMERIC(14,2) NOT NULL CHECK (min_bid_increment > 0),
  -- outcome of THIS listing
  outcome           VARCHAR(30) NOT NULL DEFAULT 'open'
                    CHECK (outcome IN ('open','unsold','won','returned_to_fresh_auction')),
  -- WINS (attributes on the relationship)
  winner_id         INT,
  winning_price     NUMERIC(14,2),
  win_date          TIMESTAMPTZ,
  win_status        VARCHAR(20)
                    CHECK (win_status IN ('awaiting_approval','approved','paid','defaulted','rejected')),
  -- APPROVES_WINNER (Seller, or an Admin acting on the Seller's behalf)
  approval_due_at   TIMESTAMPTZ,                       -- win_date + 3 days; "escalated" = pending AND past due (a query, not a flag)
  approved_by       INT REFERENCES app_user(user_id),  -- seller OR admin; Admin actions are also written to audit_log/win_log
  approval_date     TIMESTAMPTZ,
  approval_status   VARCHAR(20) CHECK (approval_status IN ('approved','rejected')),
  payment_deadline  TIMESTAMPTZ,                       -- approval_date + 7 days; NULL until final approval
  PRIMARY KEY (item_id, session_id),
  -- the winner must have registered (paid the deposit) for THIS session
  FOREIGN KEY (winner_id, session_id) REFERENCES participates_in(bidder_id, session_id),
  -- winner fields move together
  CHECK ((winner_id IS NULL) = (winning_price IS NULL)),
  CHECK ((winner_id IS NULL) = (win_date IS NULL)),
  CHECK ((winner_id IS NULL) = (win_status IS NULL)),
  CHECK ((winner_id IS NULL) = (approval_due_at IS NULL)),
  CHECK (winning_price IS NULL OR winning_price >= starting_price),
  -- approval fields move together
  CHECK ((approval_status IS NULL) = (approval_date IS NULL)),
  CHECK ((approval_status IS NULL) = (approved_by IS NULL)),
  -- outcome <-> winner
  CHECK ((outcome IN ('open','unsold')) = (winner_id IS NULL)),
  CHECK ((outcome = 'returned_to_fresh_auction') = COALESCE(win_status IN ('defaulted','rejected'), false)),
  -- win_status <-> approval / deadline
  CHECK (win_status IS NULL OR
    CASE win_status
      WHEN 'awaiting_approval' THEN approval_status IS NULL AND payment_deadline IS NULL
      WHEN 'rejected'          THEN approval_status IS NOT DISTINCT FROM 'rejected' AND payment_deadline IS NULL
      ELSE                          approval_status IS NOT DISTINCT FROM 'approved' AND payment_deadline IS NOT NULL
    END),
  CHECK (payment_deadline IS NULL OR payment_deadline > approval_date)
);
-- current_winning_bid is DERIVED: use the view below, do not store it.

-- Process Defaults / approval-escalation lookups, and the defaulter ban
CREATE INDEX idx_is_overdue_payment  ON item_session (payment_deadline) WHERE win_status = 'approved';
CREATE INDEX idx_is_overdue_approval ON item_session (approval_due_at)  WHERE win_status = 'awaiting_approval';
CREATE INDEX idx_is_defaulters       ON item_session (item_id, winner_id) WHERE win_status = 'defaulted';
CREATE INDEX idx_is_winner           ON item_session (winner_id, session_id);

-- Starting Price must be strictly greater than the session deposit
CREATE FUNCTION trg_item_session_price_gt_deposit() RETURNS trigger AS $$
DECLARE d NUMERIC;
BEGIN
  SELECT deposit_amount INTO d FROM auction_session WHERE session_id = NEW.session_id;
  IF NEW.starting_price <= d THEN
    RAISE EXCEPTION 'starting_price (%) must be greater than the session deposit (%)', NEW.starting_price, d;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER item_session_price_gt_deposit
  BEFORE INSERT OR UPDATE OF starting_price, session_id ON item_session
  FOR EACH ROW EXECUTE FUNCTION trg_item_session_price_gt_deposit();

-- an item can have only ONE live listing / active win at a time
CREATE UNIQUE INDEX uq_item_one_live_listing ON item_session (item_id)
  WHERE outcome = 'open' OR win_status IN ('awaiting_approval','approved','paid');

-- Allowed state transitions + immutability of winner / approval data
--   win_status : NULL -> awaiting_approval -> approved|rejected ; approved -> paid|defaulted ; the rest are final
--   outcome    : open -> won|unsold ; won -> returned_to_fresh_auction ; the rest are final
CREATE FUNCTION trg_item_session_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.winner_id IS NOT NULL AND (NEW.winner_id IS DISTINCT FROM OLD.winner_id
     OR NEW.winning_price IS DISTINCT FROM OLD.winning_price OR NEW.win_date IS DISTINCT FROM OLD.win_date) THEN
    RAISE EXCEPTION 'the winner of a listing cannot be changed';
  END IF;
  IF OLD.approval_status IS NOT NULL AND (NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approval_date IS DISTINCT FROM OLD.approval_date
     OR NEW.payment_deadline IS DISTINCT FROM OLD.payment_deadline) THEN
    RAISE EXCEPTION 'an approval decision (and its payment deadline) cannot be changed';
  END IF;
  IF NEW.win_status IS DISTINCT FROM OLD.win_status AND NOT (
       (OLD.win_status IS NULL                 AND NEW.win_status = 'awaiting_approval')
    OR (OLD.win_status = 'awaiting_approval'   AND NEW.win_status IN ('approved','rejected'))
    OR (OLD.win_status = 'approved'            AND NEW.win_status IN ('paid','defaulted'))) THEN
    RAISE EXCEPTION 'illegal win_status change % -> %', OLD.win_status, NEW.win_status;
  END IF;
  IF NEW.outcome <> OLD.outcome AND NOT (
       (OLD.outcome = 'open' AND NEW.outcome IN ('won','unsold'))
    OR (OLD.outcome = 'won'  AND NEW.outcome = 'returned_to_fresh_auction')) THEN
    RAISE EXCEPTION 'illegal outcome change % -> %', OLD.outcome, NEW.outcome;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER item_session_guard BEFORE UPDATE ON item_session
  FOR EACH ROW EXECUTE FUNCTION trg_item_session_guard();

-- approved_by must be the Seller who owns the session, or a real Admin
CREATE FUNCTION trg_item_session_approver_role() RETURNS trigger AS $$
BEGIN
  IF NEW.approved_by IS NOT NULL AND NOT (
       EXISTS (SELECT 1 FROM auction_session WHERE session_id = NEW.session_id AND seller_id = NEW.approved_by)
    OR EXISTS (SELECT 1 FROM admin WHERE user_id = NEW.approved_by)) THEN
    RAISE EXCEPTION 'approved_by % is neither the session seller nor an admin', NEW.approved_by;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER item_session_approver_role
  BEFORE INSERT OR UPDATE OF approved_by ON item_session
  FOR EACH ROW EXECUTE FUNCTION trg_item_session_approver_role();

-- Session guards: legal status flow, and the deposit cannot change once people registered
-- or if it would break "Starting Price > deposit".
--   scheduled -> open | cancelled ; open -> closing ; closing -> settled ; settled/cancelled are final
CREATE FUNCTION trg_session_guard() RETURNS trigger AS $$
BEGIN
  -- A session may be cancelled only before it opens. Once live it must go open -> closing -> settled.
  IF OLD.session_status = 'open' AND NEW.session_status = 'cancelled' THEN
    RAISE EXCEPTION 'a live (open) session cannot be cancelled; close and settle it instead';
  END IF;
  IF NEW.session_status <> OLD.session_status AND NOT (
       (OLD.session_status = 'scheduled' AND NEW.session_status IN ('open','cancelled'))
    OR (OLD.session_status = 'open'      AND NEW.session_status = 'closing')
    OR (OLD.session_status = 'closing'   AND NEW.session_status = 'settled')) THEN
    RAISE EXCEPTION 'illegal session_status change % -> %', OLD.session_status, NEW.session_status;
  END IF;
  IF NEW.deposit_amount <> OLD.deposit_amount AND (
       EXISTS (SELECT 1 FROM participates_in WHERE session_id = NEW.session_id)
    OR EXISTS (SELECT 1 FROM item_session WHERE session_id = NEW.session_id AND starting_price <= NEW.deposit_amount)) THEN
    RAISE EXCEPTION 'deposit cannot be changed: bidders already registered or a starting price would be <= the deposit';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER session_guard
  BEFORE UPDATE OF session_status, deposit_amount ON auction_session
  FOR EACH ROW EXECUTE FUNCTION trg_session_guard();

CREATE TABLE bid (
  bid_id        BIGSERIAL PRIMARY KEY,
  bidder_id     INT NOT NULL,                                           -- PLACES
  item_id       INT NOT NULL,
  session_id    INT NOT NULL,
  bid_amount    NUMERIC(14,2) NOT NULL CHECK (bid_amount > 0),
  -- DB-generated. clock_timestamp() (not now()) so it is the real insert time, not the
  -- transaction start. Equal bids are NOT allowed (see trigger below), so a tie should never
  -- happen; as a defensive safeguard: earliest created_at wins, then lowest bid_id.
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (item_id, session_id) REFERENCES item_session(item_id, session_id), -- PLACED_ON
  -- only registered (deposit-paying) bidders can bid
  FOREIGN KEY (bidder_id, session_id) REFERENCES participates_in(bidder_id, session_id)
);
CREATE INDEX idx_bid_listing ON bid (item_id, session_id, bid_amount DESC, created_at, bid_id);

-- ONE validation trigger for every bid. It locks the item_session row first, so concurrent bids
-- on the same item are serialised. Checks: session open and inside its time window, listing still
-- open, no defaulter, session deposit actually PAID (exact amount) and still held,
-- bid >= current highest + increment (first bid >= starting price). created_at is always set by the DB.
-- Account / verification / tax-card eligibility stays in the eligibility service (Feature 3).
CREATE FUNCTION trg_bid_validate() RETURNS trigger AS $$
DECLARE
  v_start NUMERIC; v_inc NUMERIC; v_outcome VARCHAR; v_sstatus VARCHAR;
  v_from TIMESTAMPTZ; v_to TIMESTAMPTZ; v_dep NUMERIC; v_max NUMERIC; v_min NUMERIC;
  v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
  SELECT i.starting_price, i.min_bid_increment, i.outcome, s.session_status, s.start_time, s.end_time, s.deposit_amount
    INTO v_start, v_inc, v_outcome, v_sstatus, v_from, v_to, v_dep
  FROM item_session i JOIN auction_session s ON s.session_id = i.session_id
  WHERE i.item_id = NEW.item_id AND i.session_id = NEW.session_id
  FOR UPDATE OF i;

  IF v_sstatus <> 'open' OR v_now < v_from OR v_now >= v_to THEN
    RAISE EXCEPTION 'session % is not open for bidding', NEW.session_id;
  END IF;
  IF v_outcome <> 'open' THEN
    RAISE EXCEPTION 'listing (item %, session %) is no longer open', NEW.item_id, NEW.session_id;
  END IF;
  IF EXISTS (SELECT 1 FROM item_session
             WHERE item_id = NEW.item_id AND winner_id = NEW.bidder_id AND win_status = 'defaulted') THEN
    RAISE EXCEPTION 'bidder % defaulted on item % and may not bid on it again', NEW.bidder_id, NEW.item_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM participates_in pi
                 WHERE pi.bidder_id = NEW.bidder_id AND pi.session_id = NEW.session_id AND pi.refund_status = 'held')
     OR (v_dep > 0 AND NOT EXISTS (
          SELECT 1 FROM payment p
          WHERE p.bidder_id = NEW.bidder_id AND p.deposit_session_id = NEW.session_id
            AND p.payment_type = 'deposit' AND p.payment_status = 'paid' AND p.amount = v_dep)) THEN
    RAISE EXCEPTION 'bidder % has no paid, held deposit for session %', NEW.bidder_id, NEW.session_id;
  END IF;

  SELECT MAX(bid_amount) INTO v_max FROM bid WHERE item_id = NEW.item_id AND session_id = NEW.session_id;
  v_min := CASE WHEN v_max IS NULL THEN v_start ELSE v_max + v_inc END;
  IF NEW.bid_amount < v_min THEN
    RAISE EXCEPTION 'bid % is below the minimum allowed bid %', NEW.bid_amount, v_min;
  END IF;

  NEW.created_at := clock_timestamp();      -- never trust a client-supplied timestamp
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER bid_validate BEFORE INSERT ON bid
  FOR EACH ROW EXECUTE FUNCTION trg_bid_validate();

-- Bids are immutable: no UPDATE, no DELETE.
CREATE FUNCTION trg_bid_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'bids cannot be modified or deleted'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER bid_immutable BEFORE UPDATE OR DELETE ON bid
  FOR EACH ROW EXECUTE FUNCTION trg_bid_immutable();

CREATE VIEW item_session_current_bid AS
SELECT item_id, session_id, MAX(bid_amount) AS current_winning_bid
FROM bid GROUP BY item_id, session_id;

-- ---------- Payments ----------
-- Payment deadlines live on item_session.payment_deadline (the old payment.due_date was removed).
-- One item_payment per win (no installments). The win is "fully paid" when
--   amount + deposit_credit_applied = winning_price   (checked in the payment service)
-- deposit_credit_applied > 0 only on the winner's FINAL payment (all other wins paid, none defaulted).
CREATE TABLE payment (
  payment_id             SERIAL PRIMARY KEY,
  bidder_id              INT NOT NULL REFERENCES bidder(user_id),        -- MAKES
  payment_type           payment_type NOT NULL,
  amount                 NUMERIC(14,2) NOT NULL CHECK (amount >= 0),     -- cash actually paid
  deposit_credit_applied NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deposit_credit_applied >= 0),
  payment_status         VARCHAR(20) NOT NULL DEFAULT 'pending'
                         CHECK (payment_status IN ('pending','paid','failed')),
  payment_method         VARCHAR(30),
  payment_date           TIMESTAMPTZ,
  transaction_reference  VARCHAR(100),
  deposit_session_id     INT REFERENCES auction_session(session_id),     -- DEPOSIT_FOR
  item_id                INT,                                            -- PAYS_FOR
  listing_session_id     INT,
  FOREIGN KEY (item_id, listing_session_id) REFERENCES item_session(item_id, session_id),
  CHECK ((payment_status = 'paid') = (payment_date IS NOT NULL)),
  CHECK (payment_type <> 'deposit' OR deposit_credit_applied = 0),
  CHECK (
    (payment_type = 'deposit' AND deposit_session_id IS NOT NULL AND item_id IS NULL AND listing_session_id IS NULL)
 OR (payment_type <> 'deposit' AND deposit_session_id IS NULL AND item_id IS NOT NULL AND listing_session_id IS NOT NULL)
  )
);
-- the session deposit is paid once per bidder per session (failed attempts may be retried)
CREATE UNIQUE INDEX uq_payment_one_deposit
  ON payment (bidder_id, deposit_session_id)
  WHERE payment_type = 'deposit' AND payment_status <> 'failed';

-- at most one live (non-failed) item payment per win
CREATE UNIQUE INDEX uq_payment_one_item_payment
  ON payment (item_id, listing_session_id)
  WHERE payment_type = 'item_payment' AND payment_status <> 'failed';

-- Payment guard.
--  deposit      : amount must equal the session deposit.
--  item_payment : payer must be the winner, win must be 'approved' and before payment_deadline, amount + deposit credit = winning_price,
--                 and a deposit credit (if any) must equal the session deposit.
--  A 'paid' payment can never be edited.
CREATE FUNCTION trg_payment_guard() RETURNS trigger AS $$
DECLARE v_dep NUMERIC; v_winner INT; v_price NUMERIC; v_wstatus VARCHAR; v_deadline TIMESTAMPTZ;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.payment_status = 'paid' THEN
    RAISE EXCEPTION 'a paid payment cannot be modified';
  END IF;
  IF NEW.payment_type = 'deposit' THEN
    SELECT deposit_amount INTO v_dep FROM auction_session WHERE session_id = NEW.deposit_session_id;
    IF NEW.amount <> v_dep THEN
      RAISE EXCEPTION 'deposit payment % does not match the session deposit %', NEW.amount, v_dep;
    END IF;
  ELSE
    SELECT winner_id, winning_price, win_status, payment_deadline INTO v_winner, v_price, v_wstatus, v_deadline
    FROM item_session WHERE item_id = NEW.item_id AND session_id = NEW.listing_session_id;
    IF v_winner IS DISTINCT FROM NEW.bidder_id THEN
      RAISE EXCEPTION 'payer % is not the winner of this item', NEW.bidder_id;
    END IF;
    -- creating a payment, or marking one 'paid', needs an approved win AND an unexpired deadline.
    -- (Late payment is refused even if the Admin has not run Process Defaults yet.)
    IF TG_OP = 'INSERT' OR NEW.payment_status = 'paid' THEN
      IF v_wstatus <> 'approved' THEN
        RAISE EXCEPTION 'win is not approved (status %), payment not allowed', v_wstatus;
      END IF;
      IF clock_timestamp() > v_deadline THEN
        RAISE EXCEPTION 'payment deadline (%) has passed', v_deadline;
      END IF;
    END IF;
    IF NEW.amount + NEW.deposit_credit_applied <> v_price THEN
      RAISE EXCEPTION 'amount % + deposit credit % must equal winning price %', NEW.amount, NEW.deposit_credit_applied, v_price;
    END IF;
    IF NEW.deposit_credit_applied > 0 THEN
      SELECT deposit_amount INTO v_dep FROM auction_session WHERE session_id = NEW.listing_session_id;
      IF NEW.deposit_credit_applied <> v_dep THEN
        RAISE EXCEPTION 'deposit credit % must equal the session deposit %', NEW.deposit_credit_applied, v_dep;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER payment_guard BEFORE INSERT OR UPDATE ON payment
  FOR EACH ROW EXECUTE FUNCTION trg_payment_guard();
-- the deposit credit is used at most once per bidder per session
CREATE UNIQUE INDEX uq_payment_one_credit
  ON payment (bidder_id, listing_session_id)
  WHERE deposit_credit_applied > 0 AND payment_status <> 'failed';

CREATE TABLE release_pass (
  release_pass_id   SERIAL PRIMARY KEY,
  release_pass_code VARCHAR(40) NOT NULL UNIQUE,
  issue_date        TIMESTAMPTZ NOT NULL DEFAULT now(),
  release_status    VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (release_status IN ('pending','approved','collected','revoked')),
  approved_by       INT NOT NULL REFERENCES seller(user_id),             -- APPROVES
  item_id           INT NOT NULL,
  session_id        INT NOT NULL,
  UNIQUE (item_id, session_id),                                          -- ISSUED_FOR 1:1 (the win)
  FOREIGN KEY (item_id, session_id) REFERENCES item_session(item_id, session_id)
);

-- A Release Pass can only be issued once the win is fully paid
CREATE FUNCTION trg_release_pass_requires_paid() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM item_session
                 WHERE item_id = NEW.item_id AND session_id = NEW.session_id AND win_status = 'paid') THEN
    RAISE EXCEPTION 'release pass requires a fully paid win (item %, session %)', NEW.item_id, NEW.session_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER release_pass_requires_paid
  BEFORE INSERT OR UPDATE OF item_id, session_id ON release_pass
  FOR EACH ROW EXECUTE FUNCTION trg_release_pass_requires_paid();

-- ---------- Audit log (total + disjoint specialization) ----------
-- Only real Admin actions are logged: admin_id is NOT NULL, and no automatic job writes here.
-- DECISION: Process Defaults (and an Admin approve/reject on the Seller's behalf) writes its OWN
-- audit_log + win_log pair for EACH win it changes - never one shared log for the whole run.
CREATE TABLE audit_log (
  log_id             BIGSERIAL PRIMARY KEY,
  admin_id           INT NOT NULL REFERENCES admin(user_id),             -- PERFORMS
  action_type        VARCHAR(50) NOT NULL,
  action_timestamp   TIMESTAMPTZ NOT NULL DEFAULT now(),
  action_description TEXT
);
CREATE TABLE user_log (
  log_id BIGINT PRIMARY KEY REFERENCES audit_log(log_id) ON DELETE CASCADE,
  target_user_id INT NOT NULL REFERENCES app_user(user_id),             -- TARGETS_USER
  previous_account_status account_status, new_account_status account_status
);
CREATE TABLE session_log (
  log_id BIGINT PRIMARY KEY REFERENCES audit_log(log_id) ON DELETE CASCADE,
  target_session_id INT NOT NULL REFERENCES auction_session(session_id), -- TARGETS_SESSION
  previous_session_status VARCHAR(20), new_session_status VARCHAR(20)
);
-- Admin approve/reject on the Seller's behalf, and Process Defaults
CREATE TABLE win_log (
  log_id BIGINT PRIMARY KEY REFERENCES audit_log(log_id) ON DELETE CASCADE,
  target_item_id    INT NOT NULL,                                        -- TARGETS_WIN
  target_session_id INT NOT NULL,
  previous_win_status VARCHAR(20)
    CHECK (previous_win_status IN ('awaiting_approval','approved','paid','defaulted','rejected')),
  new_win_status VARCHAR(20)
    CHECK (new_win_status IN ('awaiting_approval','approved','paid','defaulted','rejected')),
  FOREIGN KEY (target_item_id, target_session_id) REFERENCES item_session(item_id, session_id)
);

-- Total + disjoint specialization: every audit_log row must have EXACTLY ONE subtype row.
-- Deferred, so the service inserts audit_log and its subtype row in the same transaction.
CREATE FUNCTION trg_audit_one_subtype() RETURNS trigger AS $$
DECLARE n INT;
BEGIN
  SELECT (SELECT count(*) FROM user_log    WHERE log_id = NEW.log_id)
       + (SELECT count(*) FROM session_log WHERE log_id = NEW.log_id)
       + (SELECT count(*) FROM win_log     WHERE log_id = NEW.log_id) INTO n;
  IF n <> 1 THEN
    RAISE EXCEPTION 'audit_log % must have exactly one subtype row (found %)', NEW.log_id, n;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER audit_one_subtype
  AFTER INSERT ON audit_log DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_audit_one_subtype();

COMMIT;
