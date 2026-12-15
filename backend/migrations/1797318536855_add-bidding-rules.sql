-- Up Migration

-- 1. Protect bid amounts and prevent duplicate prices.

ALTER TABLE bid
  ADD CONSTRAINT ck_bid_amount_not_nan
  CHECK (bid_amount <> 'NaN'::NUMERIC);

CREATE UNIQUE INDEX uq_bid_listing_amount
  ON bid (listing_id, bid_amount);

CREATE INDEX idx_bid_listing_history
  ON bid (listing_id, bid_timestamp DESC, bid_id DESC);


-- 2. Enforce bidding rules before insertion.

CREATE FUNCTION validate_auction_bid()
RETURNS TRIGGER
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  v_session_id BIGINT;
  v_session auction_session%ROWTYPE;
  v_listing auction_listing%ROWTYPE;

  v_account_status TEXT;
  v_verification_status TEXT;
  v_bidder_type TEXT;
  v_tax_expiry DATE;

  v_refund_status TEXT;
  v_paid_amount NUMERIC;

  v_highest_bid NUMERIC;
  v_minimum_bid NUMERIC;
  v_now TIMESTAMPTZ;

BEGIN

  -- Ensure that queries see newly committed bids.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5907',
      MESSAGE = 'Bidding requires READ COMMITTED isolation';
  END IF;


  -- Reject invalid numeric values.
  IF NEW.bid_amount IS NULL
     OR NEW.bid_amount = 'NaN'::NUMERIC
     OR NEW.bid_amount <= 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5908',
      MESSAGE = 'Invalid bid amount';
  END IF;


  -- Find the auction session.
  SELECT session_id
  INTO v_session_id
  FROM auction_listing
  WHERE listing_id = NEW.listing_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5901',
      MESSAGE = 'Auction listing not found';
  END IF;


  -- Lock the session against cancellation or status changes.
  SELECT *
  INTO v_session
  FROM auction_session
  WHERE session_id = v_session_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5901',
      MESSAGE = 'Auction session not found';
  END IF;

  IF v_session.session_status <> 'LIVE' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5902',
      MESSAGE = 'Auction session is not live';
  END IF;


  -- Recheck bidder eligibility inside the database.
  SELECT
    u.account_status,
    b.verification_status,
    b.bidder_type
  INTO
    v_account_status,
    v_verification_status,
    v_bidder_type
  FROM users u
  JOIN bidder b ON b.user_id = u.user_id
  WHERE b.user_id = NEW.bidder_id
    AND u.user_role = 'BIDDER'
  FOR SHARE OF u, b;

  IF NOT FOUND
     OR v_account_status <> 'ACTIVE'
     OR v_verification_status <> 'VERIFIED' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5903',
      MESSAGE = 'Bidder is not eligible';
  END IF;


  -- Dealers must have a tax card valid beyond session end.
  IF v_bidder_type = 'DEALER' THEN

    SELECT tax_card_expiry_date
    INTO v_tax_expiry
    FROM dealer_bidder
    WHERE user_id = NEW.bidder_id
    FOR SHARE;

    IF NOT FOUND
       OR v_tax_expiry IS NULL
       OR v_tax_expiry <=
          (v_session.end_time AT TIME ZONE 'Africa/Cairo')::DATE THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P5903',
        MESSAGE = 'Dealer tax card is not valid for this session';
    END IF;

  END IF;


  -- Verify session registration.
  SELECT refund_status
  INTO v_refund_status
  FROM participates_in
  WHERE bidder_id = NEW.bidder_id
    AND session_id = v_session_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5904',
      MESSAGE = 'Bidder is not registered for this session';
  END IF;

  IF v_refund_status <> 'HELD' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5905',
      MESSAGE = 'Session deposit is no longer held';
  END IF;


  -- Verify the paid session deposit.
  SELECT amount
  INTO v_paid_amount
  FROM payment
  WHERE bidder_id = NEW.bidder_id
    AND session_id = v_session_id
    AND payment_type = 'DEPOSIT'
    AND payment_status = 'PAID'
  FOR SHARE;

  IF NOT FOUND
     OR v_paid_amount = 'NaN'::NUMERIC
     OR v_session.deposit_amount = 'NaN'::NUMERIC
     OR v_paid_amount <> v_session.deposit_amount THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5905',
      MESSAGE = 'Required session deposit has not been paid';
  END IF;


  -- Serialize concurrent bids on this listing only.
  SELECT *
  INTO v_listing
  FROM auction_listing
  WHERE listing_id = NEW.listing_id
  FOR NO KEY UPDATE;

  IF NOT FOUND
     OR v_listing.session_id <> v_session_id THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5901',
      MESSAGE = 'Auction listing not found or changed';
  END IF;

  IF v_listing.listing_status <> 'LIVE' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5902',
      MESSAGE = 'Auction listing is not live';
  END IF;


  -- Protect against invalid listing configuration.
  IF v_listing.starting_price = 'NaN'::NUMERIC
     OR v_listing.min_bid_increment = 'NaN'::NUMERIC
     OR v_listing.starting_price <= v_session.deposit_amount
     OR v_listing.min_bid_increment <= 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5909',
      MESSAGE = 'Invalid auction pricing configuration';
  END IF;


  -- Read the latest highest bid AFTER acquiring the lock.
  SELECT bid_amount
  INTO v_highest_bid
  FROM bid
  WHERE listing_id = NEW.listing_id
  ORDER BY bid_amount DESC
  LIMIT 1;


  -- Calculate the minimum allowed bid.
  v_minimum_bid := COALESCE(
    v_highest_bid + v_listing.min_bid_increment,
    v_listing.starting_price
  );

  IF NEW.bid_amount < v_minimum_bid THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5906',
      MESSAGE = 'Bid amount is below the required minimum',
      DETAIL = v_minimum_bid::TEXT;
  END IF;


  -- Check actual time after all lock waits.
  v_now := clock_timestamp();

  IF v_now < v_session.start_time
     OR v_now >= v_session.end_time THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P5902',
      MESSAGE = 'Auction is outside its bidding time';
  END IF;


  -- Never trust a client-provided timestamp.
  NEW.bid_timestamp := v_now;

  RETURN NEW;

END;
$$;


-- 3. Attach the validation trigger.

CREATE TRIGGER trg_validate_auction_bid
BEFORE INSERT ON bid
FOR EACH ROW
EXECUTE FUNCTION validate_auction_bid();


-- 4. Expose current bid information for each listing.

CREATE VIEW auction_listing_current_bid AS
SELECT
  al.listing_id,
  al.session_id,
  al.starting_price,
  al.min_bid_increment,

  highest.bid_id AS current_bid_id,
  highest.bid_amount AS current_bid_amount,
  highest.bid_timestamp AS current_bid_timestamp,

  COALESCE(
    highest.bid_amount + al.min_bid_increment,
    al.starting_price
  ) AS minimum_next_bid

FROM auction_listing al

LEFT JOIN LATERAL (
  SELECT
    b.bid_id,
    b.bid_amount,
    b.bid_timestamp
  FROM bid b
  WHERE b.listing_id = al.listing_id
  ORDER BY
    b.bid_amount DESC,
    b.bid_timestamp ASC,
    b.bid_id ASC
  LIMIT 1
) highest ON TRUE;


-- Down Migration

DROP VIEW IF EXISTS auction_listing_current_bid;

DROP TRIGGER IF EXISTS trg_validate_auction_bid ON bid;

DROP FUNCTION IF EXISTS validate_auction_bid();

DROP INDEX IF EXISTS idx_bid_listing_history;

DROP INDEX IF EXISTS uq_bid_listing_amount;

ALTER TABLE bid
  DROP CONSTRAINT IF EXISTS ck_bid_amount_not_nan;
