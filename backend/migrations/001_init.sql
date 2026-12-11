-- PostgreSQL 15+ migration: Egyptian Government Asset Auction Portal (Team 11)
-- Final schema: ERD v7 (LOT + AUCTION_LISTING) + agreed settlement / default-recovery rules.
-- Run: psql "$DATABASE_URL" -f backend/migrations/001_init.sql
--
-- Business constants kept in the SERVICE layer (not here):
--   Seller approval timeout = 3 days  -> auction_listing.approval_due_at = win_date + 3 days
--   Winner payment deadline = 7 days  -> auction_listing.payment_deadline = approval_date + 7 days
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

-- ---------- LOT: the unit that is actually auctioned ----------
-- A lot holds one or more items of the SAME type (a single car is a lot of one; a group of cars is one lot).
-- Everything below (listing, bids, winner, approval, payment, release pass) is per LOT.
-- lot_status is service-maintained, in the same transaction as the event that causes it:
--   available -> listed (added to a session) -> sold (fully paid); unsold / rejected / defaulted -> available again.
CREATE TABLE lot (
  lot_id     SERIAL PRIMARY KEY,
  lot_type   item_type   NOT NULL,
  lot_status VARCHAR(20) NOT NULL DEFAULT 'available'
             CHECK (lot_status IN ('available','listed','sold','withdrawn')),
  UNIQUE (lot_id, lot_type)               -- lets item reference (lot_id, type) so a lot cannot mix car and scrap
);

CREATE TABLE item (
  item_id     SERIAL PRIMARY KEY,
  lot_id      INT NOT NULL,                                       -- BELONGS_TO (N:1, total)
  item_type   item_type NOT NULL,                                 -- disjoint + total
  description TEXT,
  photo_url   VARCHAR(500),
  yard_id     INT NOT NULL REFERENCES storage_site(yard_id),      -- EXISTS_IN
  FOREIGN KEY (lot_id, item_type) REFERENCES lot(lot_id, lot_type)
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

-- A lot must contain at least one item (checked at COMMIT, so create the lot and its items in one transaction).
CREATE FUNCTION trg_lot_has_items() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM item WHERE lot_id = NEW.lot_id) THEN
    RAISE EXCEPTION 'lot % must contain at least one item', NEW.lot_id;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER lot_has_items
  AFTER INSERT ON lot DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_lot_has_items();

-- ---------- AUCTION_LISTING: one lot offered in one session ----------
-- It also carries WINS and APPROVES_WINNER, so one row = one listing = at most one win.
-- A fresh auction = a NEW listing of the same lot in a NEW session.
CREATE TABLE auction_listing (
  listing_id        SERIAL PRIMARY KEY,
  lot_id            INT NOT NULL REFERENCES lot(lot_id),
  session_id        INT NOT NULL REFERENCES auction_session(session_id),   -- no cascade: cancel, don't delete
  starting_price    NUMERIC(14,2) NOT NULL CHECK (starting_price > 0),
  min_bid_increment NUMERIC(14,2) NOT NULL CHECK (min_bid_increment > 0),
  -- result of THIS listing
  listing_status    VARCHAR(30) NOT NULL DEFAULT 'open'
                    CHECK (listing_status IN ('open','unsold','won','returned_to_fresh_auction')),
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
  UNIQUE (lot_id, session_id),                         -- a lot appears once per session
  UNIQUE (listing_id, session_id),                     -- lets bids / payments carry the session safely
  -- the winner must have registered (paid the deposit) for THIS session
  FOREIGN KEY (winner_id, session_id) REFERENCES participates_in(bidder_id, session_id),
  CHECK ((winner_id IS NULL) = (winning_price IS NULL)),
  CHECK ((winner_id IS NULL) = (win_date IS NULL)),
  CHECK ((winner_id IS NULL) = (win_status IS NULL)),
  CHECK ((winner_id IS NULL) = (approval_due_at IS NULL)),
  CHECK (winning_price IS NULL OR winning_price >= starting_price),
  CHECK ((approval_status IS NULL) = (approval_date IS NULL)),
  CHECK ((approval_status IS NULL) = (approved_by IS NULL)),
  CHECK ((listing_status IN ('open','unsold')) = (winner_id IS NULL)),
  CHECK ((listing_status = 'returned_to_fresh_auction') = COALESCE(win_status IN ('defaulted','rejected'), false)),
  CHECK (win_status IS NULL OR
    CASE win_status
      WHEN 'awaiting_approval' THEN approval_status IS NULL AND payment_deadline IS NULL
      WHEN 'rejected'          THEN approval_status IS NOT DISTINCT FROM 'rejected' AND payment_deadline IS NULL
      ELSE                          approval_status IS NOT DISTINCT FROM 'approved' AND payment_deadline IS NOT NULL
    END),
  CHECK (payment_deadline IS NULL OR payment_deadline > approval_date)
);
-- current highest bid is DERIVED: use the view below, do not store it.

CREATE INDEX idx_al_overdue_payment  ON auction_listing (payment_deadline) WHERE win_status = 'approved';
CREATE INDEX idx_al_overdue_approval ON auction_listing (approval_due_at)  WHERE win_status = 'awaiting_approval';
CREATE INDEX idx_al_defaulters       ON auction_listing (lot_id, winner_id) WHERE win_status = 'defaulted';
CREATE INDEX idx_al_winner           ON auction_listing (winner_id, session_id);
-- a lot can have only ONE live listing / active win at a time
CREATE UNIQUE INDEX uq_lot_one_live_listing ON auction_listing (lot_id)
  WHERE listing_status = 'open' OR win_status IN ('awaiting_approval','approved','paid');

-- The contents of a lot are frozen once it has been listed (otherwise the defaulter ban could be dodged).
CREATE FUNCTION trg_item_lot_frozen() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') AND EXISTS (SELECT 1 FROM auction_listing WHERE lot_id = OLD.lot_id) THEN
    RAISE EXCEPTION 'lot % has been listed; its items can no longer change', OLD.lot_id;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') AND EXISTS (SELECT 1 FROM auction_listing WHERE lot_id = NEW.lot_id) THEN
    RAISE EXCEPTION 'lot % has been listed; items can no longer be added to it', NEW.lot_id;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER item_lot_frozen
  BEFORE INSERT OR DELETE OR UPDATE OF lot_id, item_type ON item
  FOR EACH ROW EXECUTE FUNCTION trg_item_lot_frozen();

-- Starting Price must be strictly greater than the session deposit
CREATE FUNCTION trg_listing_price_gt_deposit() RETURNS trigger AS $$
DECLARE d NUMERIC;
BEGIN
  SELECT deposit_amount INTO d FROM auction_session WHERE session_id = NEW.session_id;
  IF NEW.starting_price <= d THEN
    RAISE EXCEPTION 'starting_price (%) must be greater than the session deposit (%)', NEW.starting_price, d;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER listing_price_gt_deposit
  BEFORE INSERT OR UPDATE OF starting_price, session_id ON auction_listing
  FOR EACH ROW EXECUTE FUNCTION trg_listing_price_gt_deposit();

-- Allowed state transitions + immutability of winner / approval data
--   win_status     : NULL -> awaiting_approval -> approved|rejected ; approved -> paid|defaulted ; the rest are final
--   listing_status : open -> won|unsold ; won -> returned_to_fresh_auction ; the rest are final
CREATE FUNCTION trg_listing_guard() RETURNS trigger AS $$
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
  IF NEW.listing_status <> OLD.listing_status AND NOT (
       (OLD.listing_status = 'open' AND NEW.listing_status IN ('won','unsold'))
    OR (OLD.listing_status = 'won'  AND NEW.listing_status = 'returned_to_fresh_auction')) THEN
    RAISE EXCEPTION 'illegal listing_status change % -> %', OLD.listing_status, NEW.listing_status;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER listing_guard BEFORE UPDATE ON auction_listing
  FOR EACH ROW EXECUTE FUNCTION trg_listing_guard();

-- approved_by must be the Seller who owns the session, or a real Admin
CREATE FUNCTION trg_listing_approver_role() RETURNS trigger AS $$
BEGIN
  IF NEW.approved_by IS NOT NULL AND NOT (
       EXISTS (SELECT 1 FROM auction_session WHERE session_id = NEW.session_id AND seller_id = NEW.approved_by)
    OR EXISTS (SELECT 1 FROM admin WHERE user_id = NEW.approved_by)) THEN
    RAISE EXCEPTION 'approved_by % is neither the session seller nor an admin', NEW.approved_by;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER listing_approver_role
  BEFORE INSERT OR UPDATE OF approved_by ON auction_listing
  FOR EACH ROW EXECUTE FUNCTION trg_listing_approver_role();

-- Session guards: legal status flow, and the deposit cannot change once people registered
-- or if it would break "Starting Price > deposit".
--   scheduled -> open | cancelled ; open -> closing ; closing -> settled ; settled/cancelled are final
CREATE FUNCTION trg_session_guard() RETURNS trigger AS $$
BEGIN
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
    OR EXISTS (SELECT 1 FROM auction_listing WHERE session_id = NEW.session_id AND starting_price <= NEW.deposit_amount)) THEN
    RAISE EXCEPTION 'deposit cannot be changed: bidders already registered or a starting price would be <= the deposit';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER session_guard
  BEFORE UPDATE OF session_status, deposit_amount ON auction_session
  FOR EACH ROW EXECUTE FUNCTION trg_session_guard();

-- ---------- Bids ----------
CREATE TABLE bid (
  bid_id      BIGSERIAL PRIMARY KEY,
  bidder_id   INT NOT NULL,                                                    -- PLACES
  listing_id  INT NOT NULL,                                                    -- PLACED_ON
  session_id  INT NOT NULL,
  bid_amount  NUMERIC(14,2) NOT NULL CHECK (bid_amount > 0),
  -- DB-generated. Equal bids are NOT allowed (see trigger), so a tie should never happen;
  -- defensive tie-break: earliest created_at, then lowest bid_id.
  created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (listing_id, session_id) REFERENCES auction_listing(listing_id, session_id),
  FOREIGN KEY (bidder_id, session_id)  REFERENCES participates_in(bidder_id, session_id)  -- only registered bidders
);
CREATE INDEX idx_bid_listing ON bid (listing_id, bid_amount DESC, created_at, bid_id);

-- ONE validation trigger for every bid. It locks the listing row first, so concurrent bids on the same
-- listing are serialised. Checks: session open and inside its time window, listing still open,
-- bidder has not defaulted on this lot, session deposit actually PAID (exact amount) and still held,
-- bid >= current highest + increment (first bid >= starting price). created_at is always set by the DB.
-- Account / verification / tax-card eligibility stays in the eligibility service (Feature 3).
CREATE FUNCTION trg_bid_validate() RETURNS trigger AS $$
DECLARE
  v_lot INT; v_start NUMERIC; v_inc NUMERIC; v_lstatus VARCHAR; v_sstatus VARCHAR;
  v_from TIMESTAMPTZ; v_to TIMESTAMPTZ; v_dep NUMERIC; v_max NUMERIC; v_min NUMERIC;
  v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
  SELECT l.lot_id, l.starting_price, l.min_bid_increment, l.listing_status,
         s.session_status, s.start_time, s.end_time, s.deposit_amount
    INTO v_lot, v_start, v_inc, v_lstatus, v_sstatus, v_from, v_to, v_dep
  FROM auction_listing l JOIN auction_session s ON s.session_id = l.session_id
  WHERE l.listing_id = NEW.listing_id
  FOR UPDATE OF l;

  IF v_sstatus <> 'open' OR v_now < v_from OR v_now >= v_to THEN
    RAISE EXCEPTION 'session % is not open for bidding', NEW.session_id;
  END IF;
  IF v_lstatus <> 'open' THEN
    RAISE EXCEPTION 'listing % is no longer open', NEW.listing_id;
  END IF;
  IF EXISTS (SELECT 1 FROM auction_listing
             WHERE lot_id = v_lot AND winner_id = NEW.bidder_id AND win_status = 'defaulted') THEN
    RAISE EXCEPTION 'bidder % defaulted on lot % and may not bid on it again', NEW.bidder_id, v_lot;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM participates_in pi
                 WHERE pi.bidder_id = NEW.bidder_id AND pi.session_id = NEW.session_id AND pi.refund_status = 'held')
     OR (v_dep > 0 AND NOT EXISTS (
          SELECT 1 FROM payment p
          WHERE p.bidder_id = NEW.bidder_id AND p.deposit_session_id = NEW.session_id
            AND p.payment_type = 'deposit' AND p.payment_status = 'paid' AND p.amount = v_dep)) THEN
    RAISE EXCEPTION 'bidder % has no paid, held deposit for session %', NEW.bidder_id, NEW.session_id;
  END IF;

  SELECT MAX(bid_amount) INTO v_max FROM bid WHERE listing_id = NEW.listing_id;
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

CREATE VIEW auction_listing_current_bid AS
SELECT listing_id, MAX(bid_amount) AS current_winning_bid
FROM bid GROUP BY listing_id;

-- ---------- Payments ----------
-- Payment deadlines live on auction_listing.payment_deadline.
-- One item_payment per won lot (no installments). The win is "fully paid" when
--   amount + deposit_credit_applied = winning_price
-- deposit_credit_applied > 0 only on the winner's FINAL payment (all other wins paid or rejected, none defaulted).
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
  listing_id             INT,                                            -- PAYS_FOR
  listing_session_id     INT,
  FOREIGN KEY (listing_id, listing_session_id) REFERENCES auction_listing(listing_id, session_id),
  CHECK ((payment_status = 'paid') = (payment_date IS NOT NULL)),
  CHECK (payment_type <> 'deposit' OR deposit_credit_applied = 0),
  CHECK (
    (payment_type = 'deposit' AND deposit_session_id IS NOT NULL AND listing_id IS NULL AND listing_session_id IS NULL)
 OR (payment_type <> 'deposit' AND deposit_session_id IS NULL AND listing_id IS NOT NULL AND listing_session_id IS NOT NULL)
  )
);
-- the session deposit is paid once per bidder per session (failed attempts may be retried)
CREATE UNIQUE INDEX uq_payment_one_deposit
  ON payment (bidder_id, deposit_session_id)
  WHERE payment_type = 'deposit' AND payment_status <> 'failed';
-- at most one live (non-failed) item payment per won lot
CREATE UNIQUE INDEX uq_payment_one_item_payment
  ON payment (listing_id)
  WHERE payment_type = 'item_payment' AND payment_status <> 'failed';
-- the deposit credit is used at most once per bidder per session
CREATE UNIQUE INDEX uq_payment_one_credit
  ON payment (bidder_id, listing_session_id)
  WHERE deposit_credit_applied > 0 AND payment_status <> 'failed';

-- Payment guard.
--  deposit      : amount must equal the session deposit.
--  item_payment : payer must be the winner; win must be 'approved' and before payment_deadline (checked when a
--                 payment is created or marked 'paid', so cleanup like pending -> failed stays possible);
--                 amount + deposit credit = winning_price; a deposit credit (if any) must equal the session deposit.
--  A 'paid' payment can never be edited.
CREATE FUNCTION trg_payment_guard() RETURNS trigger AS $$
DECLARE
  v_dep NUMERIC; v_winner INT; v_price NUMERIC; v_wstatus VARCHAR; v_deadline TIMESTAMPTZ;
  v_now TIMESTAMPTZ := clock_timestamp();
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
    SELECT winner_id, winning_price, win_status, payment_deadline
      INTO v_winner, v_price, v_wstatus, v_deadline
    FROM auction_listing WHERE listing_id = NEW.listing_id;

    IF v_winner IS DISTINCT FROM NEW.bidder_id THEN
      RAISE EXCEPTION 'payer % is not the winner of this lot', NEW.bidder_id;
    END IF;
    IF TG_OP = 'INSERT' OR NEW.payment_status = 'paid' THEN
      IF v_wstatus <> 'approved' THEN
        RAISE EXCEPTION 'win is not approved (status %), payment not allowed', v_wstatus;
      END IF;
      IF v_deadline IS NULL OR v_now > v_deadline THEN
        RAISE EXCEPTION 'payment deadline has passed; payment is no longer allowed';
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

-- ---------- Release pass ----------
CREATE TABLE release_pass (
  release_pass_id   SERIAL PRIMARY KEY,
  release_pass_code VARCHAR(40) NOT NULL UNIQUE,
  issue_date        TIMESTAMPTZ NOT NULL DEFAULT now(),
  release_status    VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (release_status IN ('pending','approved','collected','revoked')),
  approved_by       INT NOT NULL REFERENCES seller(user_id),             -- APPROVES
  listing_id        INT NOT NULL UNIQUE REFERENCES auction_listing(listing_id)   -- ISSUED_FOR 1:1 (the win)
);

-- A Release Pass can only be issued once the win is fully paid
CREATE FUNCTION trg_release_pass_requires_paid() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auction_listing WHERE listing_id = NEW.listing_id AND win_status = 'paid') THEN
    RAISE EXCEPTION 'release pass requires a fully paid win (listing %)', NEW.listing_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER release_pass_requires_paid
  BEFORE INSERT OR UPDATE OF listing_id ON release_pass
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
CREATE TABLE win_log (
  log_id BIGINT PRIMARY KEY REFERENCES audit_log(log_id) ON DELETE CASCADE,
  target_listing_id INT NOT NULL REFERENCES auction_listing(listing_id), -- TARGETS_WIN
  previous_win_status VARCHAR(20)
    CHECK (previous_win_status IN ('awaiting_approval','approved','paid','defaulted','rejected')),
  new_win_status VARCHAR(20)
    CHECK (new_win_status IN ('awaiting_approval','approved','paid','defaulted','rejected'))
);

-- Every audit_log row must have EXACTLY ONE subtype row (checked at COMMIT).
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
