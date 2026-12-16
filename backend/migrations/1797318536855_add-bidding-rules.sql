-- Up Migration

-- The service serializes bids per listing. This unique index is an additional
-- database safety net against equal bid amounts, not a replacement for validation.
CREATE UNIQUE INDEX uq_bid_listing_amount ON bid (listing_id, bid_amount);

-- Down Migration

DROP INDEX uq_bid_listing_amount;
