-- Up Migration

-- 1. User & Role Hierarchy

CREATE TABLE users (
  user_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_role TEXT NOT NULL CHECK (user_role IN ('ADMIN', 'SELLER', 'BIDDER')),
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  password TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  account_status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED')),
  CONSTRAINT uq_users_id_role UNIQUE (user_id, user_role)
);

CREATE TABLE admin (
  user_id BIGINT PRIMARY KEY,
  user_role TEXT NOT NULL DEFAULT 'ADMIN' CHECK (user_role = 'ADMIN'),
  fname TEXT NOT NULL,
  minit TEXT,
  lname TEXT NOT NULL,
  national_id TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL,
  CONSTRAINT fk_admin_user
    FOREIGN KEY (user_id, user_role) REFERENCES users (user_id, user_role)
);

CREATE TABLE seller (
  user_id BIGINT PRIMARY KEY,
  user_role TEXT NOT NULL DEFAULT 'SELLER' CHECK (user_role = 'SELLER'),
  fname TEXT NOT NULL,
  minit TEXT,
  lname TEXT NOT NULL,
  national_id TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  CONSTRAINT fk_seller_user
    FOREIGN KEY (user_id, user_role) REFERENCES users (user_id, user_role)
);

CREATE TABLE bidder (
  user_id BIGINT PRIMARY KEY,
  user_role TEXT NOT NULL DEFAULT 'BIDDER' CHECK (user_role = 'BIDDER'),
  bidder_type TEXT NOT NULL CHECK (bidder_type IN ('INDIVIDUAL', 'DEALER')),
  verification_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED')),
  CONSTRAINT uq_bidder_id_type UNIQUE (user_id, bidder_type),
  CONSTRAINT fk_bidder_user
    FOREIGN KEY (user_id, user_role) REFERENCES users (user_id, user_role),
  CONSTRAINT ck_bidder_expired_dealer_only
    CHECK (verification_status <> 'EXPIRED' OR bidder_type = 'DEALER')
);

CREATE TABLE individual_bidder (
  user_id BIGINT PRIMARY KEY,
  bidder_type TEXT NOT NULL DEFAULT 'INDIVIDUAL'
    CHECK (bidder_type = 'INDIVIDUAL'),
  fname TEXT NOT NULL,
  minit TEXT,
  lname TEXT NOT NULL,
  national_id TEXT NOT NULL UNIQUE,
  CONSTRAINT fk_individual_bidder
    FOREIGN KEY (user_id, bidder_type) REFERENCES bidder (user_id, bidder_type)
);

CREATE TABLE dealer_bidder (
  user_id BIGINT PRIMARY KEY,
  bidder_type TEXT NOT NULL DEFAULT 'DEALER'
    CHECK (bidder_type = 'DEALER'),
  company_name TEXT NOT NULL,
  commercial_register_no TEXT NOT NULL UNIQUE,
  tax_register_no TEXT NOT NULL UNIQUE,
  tax_card_expiry_date DATE NOT NULL,
  CONSTRAINT fk_dealer_bidder
    FOREIGN KEY (user_id, bidder_type) REFERENCES bidder (user_id, bidder_type)
);

-- 2. Inventory, Storage & Lots

CREATE TABLE government_body (
  body_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  body_name TEXT NOT NULL,
  contact_information TEXT
);

CREATE TABLE storage_site (
  yard_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  yard_name TEXT NOT NULL,
  location TEXT NOT NULL
);

CREATE TABLE lot (
  lot_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lot_type TEXT NOT NULL CHECK (lot_type IN ('SINGLE', 'BULK', 'SCRAP')),
  lot_status TEXT NOT NULL DEFAULT 'AVAILABLE'
    CHECK (lot_status IN ('AVAILABLE', 'LISTED', 'SOLD'))
);

CREATE TABLE item (
  item_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('CAR', 'SCRAP')),
  description TEXT NOT NULL,
  photo_url TEXT,
  item_status TEXT NOT NULL DEFAULT 'IN_YARD',
  body_id BIGINT REFERENCES government_body (body_id),
  yard_id BIGINT NOT NULL REFERENCES storage_site (yard_id),
  lot_id BIGINT NOT NULL REFERENCES lot (lot_id),
  CONSTRAINT uq_item_id_type UNIQUE (item_id, item_type)
);

CREATE TABLE car (
  item_id BIGINT PRIMARY KEY,
  item_type TEXT NOT NULL DEFAULT 'CAR' CHECK (item_type = 'CAR'),
  chassis_number TEXT NOT NULL,
  engine_cc INTEGER CHECK (engine_cc IS NULL OR engine_cc > 0),
  condition TEXT,
  CONSTRAINT fk_car_item
    FOREIGN KEY (item_id, item_type) REFERENCES item (item_id, item_type)
);

CREATE TABLE scrap (
  item_id BIGINT PRIMARY KEY,
  item_type TEXT NOT NULL DEFAULT 'SCRAP' CHECK (item_type = 'SCRAP'),
  material_type TEXT NOT NULL,
  estimated_weight NUMERIC(12, 2) NOT NULL CHECK (estimated_weight > 0),
  CONSTRAINT fk_scrap_item
    FOREIGN KEY (item_id, item_type) REFERENCES item (item_id, item_type)
);

-- 3. Auction Sessions, Listings, Bidding & Settlement

CREATE TABLE auction_session (
  session_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  session_status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (
      session_status IN (
        'DRAFT',
        'PENDING_APPROVAL',
        'SCHEDULED',
        'LIVE',
        'SUSPENDED',
        'CLOSED',
        'CANCELLED'
      )
    ),
  deposit_amount NUMERIC(14, 2) NOT NULL CHECK (deposit_amount > 0),
  session_type TEXT NOT NULL,
  seller_id BIGINT NOT NULL REFERENCES seller (user_id),
  CONSTRAINT ck_session_time_range CHECK (end_time > start_time)
);

CREATE TABLE monitors (
  admin_id BIGINT NOT NULL REFERENCES admin (user_id),
  session_id BIGINT NOT NULL REFERENCES auction_session (session_id),
  PRIMARY KEY (admin_id, session_id)
);

CREATE TABLE participates_in (
  bidder_id BIGINT NOT NULL REFERENCES bidder (user_id),
  session_id BIGINT NOT NULL REFERENCES auction_session (session_id),
  register_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  refund_status TEXT NOT NULL DEFAULT 'HELD'
    CHECK (refund_status IN ('HELD', 'ELIGIBLE', 'REFUNDED', 'FORFEITED')),
  PRIMARY KEY (bidder_id, session_id)
);

CREATE TABLE auction_listing (
  listing_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  starting_price NUMERIC(14, 2) NOT NULL CHECK (starting_price > 0),
  min_bid_increment NUMERIC(14, 2) NOT NULL CHECK (min_bid_increment > 0),
  listing_status TEXT NOT NULL DEFAULT 'SCHEDULED'
    CHECK (
      listing_status IN (
        'SCHEDULED',
        'LIVE',
        'PENDING_APPROVAL',
        'AWAITING_DOWN_PAYMENT',
        'AWAITING_FINAL_PAYMENT',
        'PAID',
        'UNSOLD',
        'REJECTED',
        'DEFAULTED',
        'CANCELLED'
      )
    ),
  lot_id BIGINT NOT NULL REFERENCES lot (lot_id),
  session_id BIGINT NOT NULL REFERENCES auction_session (session_id),
  winner_bidder_id BIGINT REFERENCES bidder (user_id),
  winning_price NUMERIC(14, 2)
    CHECK (winning_price IS NULL OR winning_price >= starting_price),
  win_date TIMESTAMPTZ,
  approved_by_seller_id BIGINT REFERENCES seller (user_id),
  approval_date TIMESTAMPTZ,
  approval_status TEXT
    CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  CONSTRAINT ck_approval_requires_winner
    CHECK (approved_by_seller_id IS NULL OR winner_bidder_id IS NOT NULL)
);

CREATE TABLE bid (
  bid_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bid_amount NUMERIC(14, 2) NOT NULL CHECK (bid_amount > 0),
  bid_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  bidder_id BIGINT NOT NULL REFERENCES bidder (user_id),
  listing_id BIGINT NOT NULL REFERENCES auction_listing (listing_id)
);

CREATE TABLE payment (
  payment_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_type TEXT NOT NULL
    CHECK (payment_type IN ('DEPOSIT', 'DOWN_PAYMENT', 'FINAL_BALANCE')),
  payment_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (payment_status IN ('PENDING', 'PAID', 'OVERDUE', 'FORFEITED')),
  transaction_reference TEXT,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT,
  payment_date TIMESTAMPTZ,
  due_date TIMESTAMPTZ,
  bidder_id BIGINT NOT NULL REFERENCES bidder (user_id),
  session_id BIGINT REFERENCES auction_session (session_id),
  listing_id BIGINT REFERENCES auction_listing (listing_id),
  CONSTRAINT ck_payment_target CHECK (
    (
      payment_type = 'DEPOSIT'
      AND session_id IS NOT NULL
      AND listing_id IS NULL
    )
    OR (
      payment_type IN ('DOWN_PAYMENT', 'FINAL_BALANCE')
      AND listing_id IS NOT NULL
      AND session_id IS NULL
    )
  )
);

CREATE TABLE release_pass (
  release_pass_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release_pass_code TEXT NOT NULL UNIQUE,
  issue_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  release_status TEXT NOT NULL DEFAULT 'ISSUED',
  seller_id BIGINT NOT NULL REFERENCES seller (user_id),
  listing_id BIGINT NOT NULL UNIQUE REFERENCES auction_listing (listing_id)
);

-- 4. Audit & Logging

CREATE TABLE audit_log (
  log_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  log_type TEXT NOT NULL CHECK (log_type IN ('USER', 'SESSION')),
  actor_type TEXT NOT NULL DEFAULT 'ADMIN'
    CHECK (actor_type IN ('ADMIN', 'SYSTEM')),
  action_type TEXT NOT NULL,
  action_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  action_description TEXT,
  admin_id BIGINT REFERENCES admin (user_id),
  CONSTRAINT uq_audit_log_id_type UNIQUE (log_id, log_type),
  CONSTRAINT ck_audit_actor CHECK (
    (actor_type = 'ADMIN' AND admin_id IS NOT NULL)
    OR (actor_type = 'SYSTEM' AND admin_id IS NULL)
  )
);

CREATE TABLE user_log (
  log_id BIGINT PRIMARY KEY,
  log_type TEXT NOT NULL DEFAULT 'USER' CHECK (log_type = 'USER'),
  previous_account_status TEXT
    CHECK (previous_account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED')),
  new_account_status TEXT
    CHECK (new_account_status IN ('ACTIVE', 'SUSPENDED', 'BANNED')),
  target_user_id BIGINT NOT NULL REFERENCES users (user_id),
  CONSTRAINT fk_user_log_audit
    FOREIGN KEY (log_id, log_type) REFERENCES audit_log (log_id, log_type)
);

CREATE TABLE session_log (
  log_id BIGINT PRIMARY KEY,
  log_type TEXT NOT NULL DEFAULT 'SESSION' CHECK (log_type = 'SESSION'),
  previous_session_status TEXT
    CHECK (
      previous_session_status IN (
        'DRAFT',
        'PENDING_APPROVAL',
        'SCHEDULED',
        'LIVE',
        'SUSPENDED',
        'CLOSED',
        'CANCELLED'
      )
    ),
  new_session_status TEXT
    CHECK (
      new_session_status IN (
        'DRAFT',
        'PENDING_APPROVAL',
        'SCHEDULED',
        'LIVE',
        'SUSPENDED',
        'CLOSED',
        'CANCELLED'
      )
    ),
  session_id BIGINT NOT NULL REFERENCES auction_session (session_id),
  CONSTRAINT fk_session_log_audit
    FOREIGN KEY (log_id, log_type) REFERENCES audit_log (log_id, log_type)
);

-- 5. Partial Unique & Lookup Indexes

-- Prevent a lot from having multiple active or already-paid listings at once
-- while still allowing re-listing after UNSOLD, REJECTED, DEFAULTED, CANCELLED.
CREATE UNIQUE INDEX uq_auction_listing_active_or_paid_lot
  ON auction_listing (lot_id)
  WHERE listing_status IN (
    'SCHEDULED',
    'LIVE',
    'PENDING_APPROVAL',
    'AWAITING_DOWN_PAYMENT',
    'AWAITING_FINAL_PAYMENT',
    'PAID'
  );

-- Enforce one active/paid deposit per (bidder, session)
CREATE UNIQUE INDEX uq_payment_active_deposit
  ON payment (bidder_id, session_id)
  WHERE payment_type = 'DEPOSIT' AND payment_status IN ('PENDING', 'PAID');

-- Enforce at most one DOWN_PAYMENT and one FINAL_BALANCE per listing
CREATE UNIQUE INDEX uq_payment_listing_installment
  ON payment (listing_id, payment_type)
  WHERE listing_id IS NOT NULL;

-- Foreign-key and hot-path lookup indexes
CREATE INDEX idx_item_lot_id ON item (lot_id);
CREATE INDEX idx_item_yard_id ON item (yard_id);
CREATE INDEX idx_auction_session_seller_id ON auction_session (seller_id);
CREATE INDEX idx_auction_session_status_times
  ON auction_session (session_status, start_time, end_time);
CREATE INDEX idx_participates_in_session_id ON participates_in (session_id);
CREATE INDEX idx_auction_listing_session_id ON auction_listing (session_id);
CREATE INDEX idx_auction_listing_winner_bidder_id
  ON auction_listing (winner_bidder_id)
  WHERE winner_bidder_id IS NOT NULL;
CREATE INDEX idx_bid_listing_amount
  ON bid (listing_id, bid_amount DESC, bid_timestamp ASC);
CREATE INDEX idx_bid_bidder_id ON bid (bidder_id);
CREATE INDEX idx_payment_bidder_id ON payment (bidder_id);
CREATE INDEX idx_payment_pending_due_date
  ON payment (due_date)
  WHERE payment_status = 'PENDING' AND due_date IS NOT NULL;
CREATE INDEX idx_user_log_target_user_id ON user_log (target_user_id);
CREATE INDEX idx_session_log_session_id ON session_log (session_id);

-- Down Migration

DROP TABLE IF EXISTS session_log;
DROP TABLE IF EXISTS user_log;
DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS release_pass;
DROP TABLE IF EXISTS payment;
DROP TABLE IF EXISTS bid;
DROP TABLE IF EXISTS auction_listing;
DROP TABLE IF EXISTS participates_in;
DROP TABLE IF EXISTS monitors;
DROP TABLE IF EXISTS auction_session;
DROP TABLE IF EXISTS scrap;
DROP TABLE IF EXISTS car;
DROP TABLE IF EXISTS item;
DROP TABLE IF EXISTS lot;
DROP TABLE IF EXISTS storage_site;
DROP TABLE IF EXISTS government_body;
DROP TABLE IF EXISTS dealer_bidder;
DROP TABLE IF EXISTS individual_bidder;
DROP TABLE IF EXISTS bidder;
DROP TABLE IF EXISTS seller;
DROP TABLE IF EXISTS admin;
DROP TABLE IF EXISTS users;
