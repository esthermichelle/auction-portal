# Business rules

## Terms

- **Lot / Listing** (matches the ERD): a **Lot** is the thing a Seller owns (`lot_status`). Each time a Lot is put into a session it becomes an **Auction Listing** (`auction_listing`, with `listing_status`). Bids, wins and payments attach to the listing, not to the lot. In this file "item" means the lot being sold.
- **Starting Price**: initial price set by the Seller (strictly greater than the Session Deposit).
- **Minimum Bid Increment**: every bid must be >= current highest bid + increment (first bid >= Starting Price). Equal bids are not allowed. Defensive tie-break: earliest `created_at`, then lowest `bid_id`. `created_at` is always set by the database.

## Eligibility (Feature 3, enforced in the backend service)

A bidder may register and bid only if:

- `account_status = 'active'`,
- `verification_status = 'approved'`,
- for dealers: `tax_card_expiry_date` is later than the session `end_time`.
Fraud detection only flags to the Admin. The Admin decides. Nothing is suspended automatically.

## Deposit

- One **Session Deposit** per bidder per session (not per lot). Bidding requires a *paid* deposit payment of the exact amount, **and** the deposit must still be `held` (a refunded or forfeited deposit cannot be used to bid).
- `refund_status`: `held` -> `refunded` | `forfeited` | `applied` (final, never reverts).
- Bidder who wins nothing (including registered bidders who never bid): refunded when the session is settled.
- All won lots are paid at full price (`item_payment`, no installments). If the winner pays every approved lot, the deposit is applied as credit to the **final** payment (`applied`).
- Any default => whole deposit `forfeited`, no deduction. Lots already paid stay with the winner (Release Pass issued).
- A default on one lot does **not** cancel the winner's other approved lots. Their payment deadlines stay valid, but the deposit is already forfeited, so they are paid at full price with no credit.
- If the last open obligation ends in Seller rejection => deposit `refunded`. All wins rejected => `refunded`.

## Winners, approval, payment

- Seller approves each listing's winner separately. Seller timeout **3 days**; after that the request is *escalated* to the Admin (a query: `awaiting_approval AND approval_due_at <= now()`, not a stored status). Admin may approve/reject on the Seller's behalf; this is audit-logged.
- Payment deadline = **7 days after final approval**, stored per win (`payment_deadline`). No payment (create or complete) is accepted after it, even before Process Defaults runs.
- `win_status`: `awaiting_approval` -> `approved` | `rejected`; `approved` -> `paid` | `defaulted`.
- Seller rejection: the lot returns to a fresh auction, no forfeiture.

## Lot status

- `lot_status` is lot-level: `available`, `listed`, `sold`, `withdrawn`.
- A lot becomes `listed` when added to a session, and `sold` only after it is fully paid.
- Unsold, rejected and defaulted lots go back to `available` so the Seller can list them in a new session. The result of each listing is recorded on `auction_listing.listing_status` (`open`, `unsold`, `won`, `returned_to_fresh_auction`).
- A lot never mixes cars and scrap (`item_type` must equal `lot_type`).
- The service updates `lot_status` in the same transaction as the operation that causes the change.

## Settlement (extra feature)

- Session flow: `scheduled` -> `open` -> `closing` -> `settled`. `settled` = winners picked + non-winners refunded (does not wait for payments). A session can be cancelled only while `scheduled`.
- Listings with no bids: `listing_status = 'unsold'` (excluded from "every listing has a winner").
- Closing a session is a manual **Admin** action in one transaction with `SELECT ... FOR UPDATE` on the session (idempotent). Real `admin_id` is written to `audit_log` + `session_log`.
- **Process Defaults** is a manual Admin action (no background job): finds `approved` wins past `payment_deadline`, sets win `defaulted`, forfeits the deposit only `WHERE refund_status = 'held'`, re-lists depend on the *win* update, not the deposit update. Any leftover `pending` payment on the defaulted win is set to `failed` by the service. Each changed win gets its **own** `audit_log` + `win_log`.
- Fresh auction = new `auction_listing` in a new session created by the Seller (new deposit applies). A bidder who defaulted on a lot can never bid on that lot again (other lots are fine).

## Decisions (settled)

1. **Who moves a session from `scheduled` to `open`?** The session's own Seller or any Admin. Other Sellers and bidders get 403. The change is written to `session_log` (and `audit_log` when an Admin does it).
2. **May the Admin close a session before its `end_time`?** Yes. The Admin may close an `open` session early. An early close is marked clearly in `session_log` (the description states it was closed before `end_time`) and the real `admin_id` is recorded in `audit_log`.
