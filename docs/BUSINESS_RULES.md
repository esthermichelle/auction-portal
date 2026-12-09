# Business rules (final baseline)

Source of truth for the schema in `backend/migrations/001_init.sql`. ERD: `docs/auction_portal_ERD_v5-final.drawio` (the ERD still needs the edits listed at the bottom).

## Terms
- **Starting Price**: initial price set by the Seller (strictly greater than the Session Deposit).
- **Minimum Bid Increment**: every bid must be >= current highest bid + increment (first bid >= Starting Price). Equal bids are not allowed. Defensive tie-break: earliest `created_at`, then lowest `bid_id`. `created_at` is always set by the database.

## Deposit
- One **Session Deposit** per bidder per session (not per item). Bidding requires a *paid* deposit payment of the exact amount.
- `refund_status`: `held` -> `refunded` | `forfeited` | `applied` (final, never reverts).
- Bidder who wins nothing (including registered bidders who never bid): refunded when the session is settled.
- All won items are paid at full price (`item_payment`, no installments). If the winner pays every approved item, the deposit is applied as credit to the **final** payment (`applied`).
- Any default => whole deposit `forfeited`, no deduction. Items already paid stay with the winner (Release Pass issued).
- If the last open obligation ends in Seller rejection => deposit `refunded`. All wins rejected => `refunded`.

## Winners, approval, payment
- Seller approves each item's winner separately. Seller timeout **3 days**; after that the request is *escalated* to the Admin (a query: `awaiting_approval AND approval_due_at <= now()`, not a stored status). Admin may approve/reject on the Seller's behalf; this is audit-logged.
- Payment deadline = **7 days after final approval**, stored per win (`payment_deadline`). No payment (create or complete) is accepted after it, even before Process Defaults runs.
- `win_status`: `awaiting_approval` -> `approved` | `rejected`; `approved` -> `paid` | `defaulted`.
- Seller rejection: item returns to a fresh auction, no forfeiture.

## Settlement (extra feature)
- Session flow: `scheduled` -> `open` -> `closing` -> `settled`. `settled` = winners picked + non-winners refunded (does not wait for payments). A session can be cancelled only while `scheduled`.
- Items with no bids: `outcome = 'unsold'` (excluded from "every item has a winner").
- Closing a session is a manual **Admin** action in one transaction with `SELECT ... FOR UPDATE` on the session (idempotent). Real `admin_id` is written to `audit_log` + `session_log`.
- **Process Defaults** is a manual Admin action (no background job): finds `approved` wins past `payment_deadline`, sets win `defaulted`, forfeits the deposit only `WHERE refund_status = 'held'`, re-lists depend on the *win* update, not the deposit update. Each changed win gets its **own** `audit_log` + `win_log`.
- Fresh auction = new `item_session` in a new session created by the Seller (new deposit applies). A bidder who defaulted on an item can never bid on that item again (other items are fine).

## ERD v5 edits still to make (SQL already has them)
WINS: `win_status`, `approval_due_at`, `payment_deadline`, `outcome` on ITEM_SESSION; APPROVES_WINNER: `approved_by` = Seller or Admin; PAYMENT: `payment_status`, `deposit_credit_applied`, drop `due_date`, types `deposit`/`item_payment`; BID: `created_at`; `refund_status` adds `held`/`applied`; new audit subtype `WIN_LOG`.
