# Settlement

How an auction session is closed, how winners are approved and paid, how the
Session Deposit is settled, and how defaults are recovered. This document
follows `docs/BUSINESS_RULES.md`; where the current database schema differs
from the rules, the difference is listed in
[Known discrepancies](#known-discrepancies-between-the-rules-and-the-current-schema)
instead of changing the rules.

## Purpose and actors

Settlement turns the bids placed during a live session into sales: winners
are picked, each winner is approved (or rejected) by the Seller, approved
winners pay in full, deposits are refunded, applied or forfeited, and lots
that are not sold return to `available` for a fresh auction.

| Actor | Role in settlement |
| --- | --- |
| **Admin** | Opens/closes sessions on behalf of the system, approves or rejects winners when the Seller times out, runs **Process Defaults**, and is the actor recorded in the audit log. |
| **Seller** | Owns the lots. Sets the Starting Price and Minimum Bid Increment, approves or rejects each listing's winner within 3 days, and issues the Release Pass after full payment. |
| **Bidder** | Pays one Session Deposit per session, bids on listings, pays for every approved win in full, and receives the deposit back (or as credit) when the rules say so. |

Terms used below (from `BUSINESS_RULES.md`):

- **Lot**: the thing a Seller owns (`lot_status`). One or more items of the
  same type. Each time a Lot is put into a session it becomes an
  **Auction Listing** (`auction_listing`, with `listing_status`). Bids, wins
  and payments attach to the listing, not to the lot. Items have no status.
- **Starting Price**: initial price set by the Seller, strictly greater than
  the Session Deposit.
- **Minimum Bid Increment**: every bid must be at least the current highest
  bid plus the increment (the first bid must be at least the Starting Price).
  Equal bids are not allowed. Tie-break, defensively: earliest `created_at`,
  then lowest `bid_id`. `created_at` is always set by the database.
- **Session Deposit**: one deposit per bidder per session (not per lot).
  Bidding requires a *paid* deposit payment of the exact amount, and the
  deposit must still be `held`.

## State machines

### Session

`scheduled` → `open` → `closing` → `settled`. A session can be cancelled
only while `scheduled`. `settled` means winners are picked and non-winners
are refunded; it does **not** wait for payments.

```mermaid
stateDiagram-v2
    [*] --> scheduled
    scheduled --> open : Seller or Admin opens
    scheduled --> cancelled : Cancel while scheduled
    open --> closing : Admin closes session
    closing --> settled : Winners picked, non-winners refunded
    settled --> [*]
    cancelled --> [*]
```

Decisions that apply here:

- Who moves a session from `scheduled` to `open`? The session's own Seller
  or any Admin. Other Sellers and bidders get 403. The change is written to
  `session_log` (and to `audit_log` when an Admin does it).
- May the Admin close a session before its `end_time`? Yes. An early close
  is marked clearly in `session_log` (the description states it was closed
  before `end_time`) and the real `admin_id` is recorded in `audit_log`.

### Listing

The result of each listing is recorded on `auction_listing.listing_status`.
Listings with no bids become `unsold` (they are excluded from "every listing
has a winner").

```mermaid
stateDiagram-v2
    [*] --> open : Lot listed in a session
    open --> won : Highest bid wins at close
    open --> unsold : No bids at close
    won --> returned_to_fresh_auction : Winner rejected or defaults
    unsold --> [*]
    returned_to_fresh_auction --> [*]
```

### Win

Seller approval decides each win separately. The Seller timeout is
**3 days**; after that the request is *escalated* to the Admin. Escalation is
a query (`awaiting_approval AND approval_due_at <= now()`), not a stored
status. The payment deadline is **7 days after final approval**, stored per
win (`payment_deadline`).

```mermaid
stateDiagram-v2
    [*] --> awaiting_approval : Winner picked at close
    awaiting_approval --> approved : Seller approves (or Admin after timeout)
    awaiting_approval --> rejected : Seller rejects (or Admin after timeout)
    approved --> paid : Paid in full before payment_deadline
    approved --> defaulted : Process Defaults after payment_deadline
    rejected --> [*]
    paid --> [*]
    defaulted --> [*]
```

### Lot

`lot_status` is lot-level. A lot becomes `listed` when added to a session
and `sold` only after it is fully paid. Unsold, rejected and defaulted lots
go back to `available` so the Seller can list them in a new session. The
service updates `lot_status` in the same transaction as the operation that
causes the change. A lot never mixes cars and scrap (`item_type` must equal
`lot_type`).

```mermaid
stateDiagram-v2
    [*] --> available : Lot created
    available --> listed : Added to a session
    available --> withdrawn : Seller withdraws (no live listing)
    listed --> sold : Fully paid
    listed --> available : Unsold, rejected or defaulted
    sold --> [*]
    withdrawn --> [*]
```

## Deposit outcomes

`refund_status`: `held` → `refunded` | `forfeited` | `applied`. All three
outcomes are final; `held` never reverts once it changes.

| Outcome | When it happens | Rule |
| --- | --- | --- |
| `held` | The bidder paid the exact Session Deposit and the session has not settled for this bidder yet. | Only a *paid* deposit that is still `held` can be used to bid. A refunded or forfeited deposit cannot be used to bid. |
| `refunded` | The bidder won nothing (including registered bidders who never bid), or every win was rejected by the Seller, or the last open obligation ends in a Seller rejection. | Refunded when the session is settled. No forfeiture on a Seller rejection: the lot returns to a fresh auction. |
| `forfeited` | The bidder defaults on **any** approved win (no payment by the deadline, handled by Process Defaults). | The **whole** deposit is forfeited, with no deduction. Lots already paid stay with the winner (Release Pass issued). A default on one lot does not cancel the winner's other approved lots: their payment deadlines stay valid, but the deposit is already forfeited, so they are paid at full price with no credit. |
| `applied` | The winner paid every approved lot in full. | The deposit is applied as credit to the **final** payment (`applied`). All won lots are paid at full price (`item_payment`, no installments) before the credit lands on the last one. |

## Flows

### 1. Close Session (Admin)

A manual Admin action, run as **one transaction** with
`SELECT ... FOR UPDATE` on the session row. Running it again is a no-op
(idempotent): the conditional status changes simply match nothing the
second time.

1. Lock the session row (`SELECT ... FOR UPDATE`) and confirm it is `open`
   (an Admin may also close an `open` session before its `end_time`; the
   early close is stated in the `session_log` description).
2. Move the session `open` → `closing`.
3. For every `open` listing, pick the winner: the highest bid. Defensive
   tie-break: earliest `created_at`, then lowest `bid_id` (`created_at` is
   set by the database; equal bids are not accepted in the first place).
   Listings with no bids become `unsold` and have no winner.
4. Create a win per winning listing in `awaiting_approval`, with
   `approval_due_at` set 3 days ahead.
5. Refund every participant who won nothing — including registered bidders
   who never bid — by setting their deposit `held` → `refunded`.
6. Move the session `closing` → `settled`. `settled` means winners are
   picked and non-winners refunded; it does not wait for payments.
7. Write `session_log` (previous/new session status) and `audit_log` with
   the **real `admin_id`** of the Admin who closed the session.

### 2. Winner Approval (Seller, 3-day timeout, Admin escalation)

1. Each listing's winner is approved separately by the Seller
   (`awaiting_approval` → `approved` | `rejected`).
2. The Seller has **3 days**. If `approval_due_at` passes with no decision,
   the win is *escalated*: escalation is not a stored status, it is the
   query `awaiting_approval AND approval_due_at <= now()`.
3. After escalation, an Admin may approve or reject on the Seller's behalf;
   this is audit-logged.
4. Approval is final for that win and starts the payment clock:
   `payment_deadline` = **7 days after final approval**.
5. Rejection: the lot returns to `available` for a fresh auction and there
   is no forfeiture. If rejection closes the winner's last open obligation,
   the deposit is `refunded`; if all wins are rejected, the deposit is
   `refunded`.

### 3. Payment, with deposit credit on the final payment

1. All won lots are paid at **full price** (`item_payment`, no
   installments). The deadline is per win: **7 days after final approval**.
2. No payment (create or complete) is accepted after `payment_deadline` —
   even before Process Defaults runs.
3. When the winner has paid every approved lot in full, the deposit is
   `applied` as credit to the **final** payment. Until that last payment,
   the deposit stays `held`.
4. If the winner defaults on one lot, the deposit is already `forfeited`
   (whole deposit, no deduction), so the other approved lots — which stay
   valid — are paid at full price with no credit. Lots already paid stay
   with the winner and their Release Pass is issued.
5. A fully paid lot becomes `sold` (`lot_status` updated in the same
   transaction as the payment), and the Release Pass belongs to the
   listing.

### 4. Process Defaults (Admin)

A manual Admin action — there is no background job. It is safe to run more
than once (idempotent) because every write is a conditional update on a row
locked with `SELECT ... FOR UPDATE`, and each changed win gets its **own**
`audit_log` + `win_log` rows.

1. Find wins still `approved` whose `payment_deadline` has passed.
2. For each such win, in one transaction per win:
   - set the win `approved` → `defaulted` (conditional on the current
     status, so a re-run matches nothing);
   - forfeit the bidder's deposit **only** `WHERE refund_status = 'held'`
     (a deposit that was already refunded/applied/forfeited is untouched) —
     the re-listing below depends on the *win* update, not on whether the
     deposit update matched;
   - set any leftover `pending` payment on the defaulted win to `failed`
     (service-side);
   - return the lot to `available` (`listed` is recorded on the listing as
     `returned_to_fresh_auction`) so the Seller can offer it again;
   - write that win's own `audit_log` + `win_log` rows with the real
     `admin_id`.
3. A bidder who defaulted on a lot can never bid on that lot again (other
   lots are fine).

**Fresh auction** = a new `auction_listing` in a new session created by the
Seller (a new deposit applies). Rejected, unsold and defaulted lots all
return to `available` for this.

## Which rules the database enforces, and which the services must

| Rule | Enforced by |
| --- | --- |
| Value domains (statuses, types, positive amounts, `end_time > start_time`, Starting Price `> 0`, Minimum Bid Increment `> 0`, winning price ≥ Starting Price) | Database `CHECK` constraints |
| One active/paid listing per lot; one active/paid deposit per (bidder, session); at most one installment pair per listing | Database partial unique indexes |
| Foreign keys: lot ↔ listing, item ↔ car/scrap subtype, `audit_log` ↔ subtype row (`user_log`, `session_log`, `win_log`) | Database FKs |
| Payment targets: deposit payments belong to a session, item payments to a listing | Database `CHECK` (`ck_payment_target`) |
| Deposit is paid, exact amount, and still `held` before bidding | Service (reads the deposit row inside the bidding transaction) |
| Bid ≥ Starting Price (first bid) and ≥ highest bid + Minimum Bid Increment; equal bids rejected; tie-break earliest `created_at`, then lowest `bid_id` | Service, transactionally against the listing (the DB stores `created_at`/`bid_timestamp`); never pre-check outside the transaction that inserts the bid |
| State transitions themselves (session, listing, win, lot, deposit) and `lot_status` updates in the same transaction as the causing operation | Service |
| Who may open a session (owning Seller or Admin, others 403); early close marking; real `admin_id` in `audit_log` | Service (+ audit writes) |
| 3-day Seller approval timeout and Admin escalation query; 7-day payment deadline (reject late create/complete even before Process Defaults) | Service |
| Deposit outcomes: refund non-winners at settle, refund on all-rejected / last-obligation rejection, `applied` credit on the final payment only, whole-deposit `forfeited` on any default | Service |
| Close Session atomicity: `SELECT ... FOR UPDATE` on the session, winner selection, `unsold` marking, refunds, idempotent re-runs | Service |
| Process Defaults: conditional updates (`WHERE refund_status = 'held'`), per-win row locks, leftover `pending` payment → `failed`, one `audit_log` + `win_log` per changed win, re-listing tied to the win update | Service (DB FKs guarantee each audit row has exactly its subtype row) |
| Defaulted bidder never bids on the same lot again; fresh auction = new listing in a new session with a new deposit | Service |
| Eligibility to register and bid (`account_status = active`, `verification_status = approved`, dealer tax card later than session `end_time`); fraud flags to the Admin, who decides — nothing suspended automatically | Service |

## Known discrepancies between the rules and the current schema

The rules above are the approved business rules (`docs/BUSINESS_RULES.md`,
the authority below the schema). The migration currently on `main`
(`backend/migrations/1797025308718_initial-schema.sql`) does **not** yet
model all of them. These gaps are recorded here so nobody reads the rules
as already enforced. They need schema changes (new migrations); no code in
this repository changes them as part of documenting settlement:

- **Session states**: the rules use `scheduled → open → closing → settled`
  (+ `cancelled`). The migration uses `DRAFT`, `PENDING_APPROVAL`,
  `SCHEDULED`, `LIVE`, `SUSPENDED`, `CLOSED`, `CANCELLED` — no `closing`
  state and different names.
- **Listing states**: the rules use `open`, `won`, `unsold`,
  `returned_to_fresh_auction`. The migration uses `SCHEDULED`, `LIVE`,
  `PENDING_APPROVAL`, `AWAITING_DOWN_PAYMENT`, `AWAITING_FINAL_PAYMENT`,
  `PAID`, `UNSOLD`, `REJECTED`, `DEFAULTED`, `CANCELLED`.
- **Win state**: the rules have a per-win status (`awaiting_approval`,
  `approved`, `rejected`, `paid`, `defaulted`) with `approval_due_at` and
  `payment_deadline`. The migration has no win table: approval is
  `approval_status`/`approved_by_seller_id`/`approval_date` on the listing,
  and there are no `approval_due_at` or `payment_deadline` columns.
- **Deposit outcomes**: the rules use `held`, `refunded`, `forfeited`,
  `applied`. The migration's `participates_in.refund_status` is `HELD`,
  `ELIGIBLE`, `REFUNDED`, `FORFEITED` — `ELIGIBLE` instead of `applied`,
  and no credit-on-final-payment column.
- **Payments**: the rules say won lots are paid at full price
  (`item_payment`, no installments). The migration instead splits a listing
  payment into `DOWN_PAYMENT` + `FINAL_BALANCE` (one of each per listing).
- **Audit subtypes**: the rules need `win_log` rows per defaulted/approved
  win. The migration only has `user_log` and `session_log`;
  `audit_log.log_type` is `USER | SESSION` — no `WIN`.
- **Lot states**: the rules include `withdrawn`. The migration's
  `lot_status` is only `AVAILABLE`, `LISTED`, `SOLD`.
- **Database triggers**: the rules were designed assuming several rules are
  also enforced by database triggers/functions. The current migration
  contains **no triggers** — enforcement today is `CHECK`s, FKs and partial
  unique indexes only, so every lifecycle rule above must be implemented
  transactionally in the services.
