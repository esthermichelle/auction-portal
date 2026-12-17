# Domain Rules & State Machines

Canonical business rules for the **Egyptian Government Asset Auction Portal**.

---

## 1. User Roles & Access

Every registered `USER` holds **exactly one** role (`ADMIN`, `SELLER`, or `BIDDER`) and an `account_status` (`ACTIVE`, `SUSPENDED`, `BANNED`, or `DEFAULTED` — see [`account_status`](#account_status-users) below). Unregistered **Public Viewers** have read-only access to browse auctions, monitor live sessions, and view final results without signing in.

- **Admin** *(General Authority for Governmental Services officer)*:
  - Create other Admin accounts and Seller accounts.
  - Manage `SELLER` and `BIDDER` account statuses (`ACTIVE`, `SUSPENDED`, `BANNED`, and manual offline restoration of `BANNED` / `DEFAULTED` accounts). **v1 rule:** Admins can create Admins, but status changes never target an `ADMIN` account (`403`); Admin-on-Admin suspension/banning is deferred post-v1.
  - Review and approve/reject Bidder verification documents.
  - Manage `STORAGE_SITE` and `GOVERNMENT_BODY` reference records (create, edit anytime, and delete only when unreferenced by any `ITEM`).
  - Review and approve Seller-created auction sessions (`DRAFT` -> `PENDING_APPROVAL` -> `SCHEDULED`).
  - Monitor `LIVE` sessions (`MONITORS`) and suspend, cancel, or extend `end_time`.
  - View `AUDIT_LOG` (`USER_LOG` and `SESSION_LOG`).
- **Seller** *(General Authority for Governmental Services agent)*:
  - Create `LOT` records with initial `CAR` or `SCRAP` items at a single `STORAGE_SITE` (`yard_id`), optionally linked to a `GOVERNMENT_BODY` (`body_id`): `SINGLE` = 1 `CAR`, `BULK` = >= 2 `CAR`s, `SCRAP` = >= 1 `SCRAP` (case-insensitive unique `car.chassis_number`).
  - Edit `AVAILABLE` lot yard assignments and item specs; add/remove items or delete a lot only while `AVAILABLE` and never referenced by any `AUCTION_LISTING` (preserving lot composition minimums).
  - Create auction sessions (`session_type`: `SINGLE_VEHICLES` or `BULK_AND_SCRAP`, `start_time`, `end_time`, `deposit_amount`) and submit for Admin approval.
  - Add `AUCTION_LISTING` rows (`starting_price > deposit_amount`, `min_bid_increment`) matching the session type (`SINGLE_VEHICLES` -> `SINGLE` lots only; `BULK_AND_SCRAP` -> `BULK` or `SCRAP` lots only), and re-list `AVAILABLE` lots in new sessions.
  - Approve or reject winning bids after a session closes.
  - Issue and approve a `RELEASE_PASS` per fully `PAID` listing.
- **Bidder** *(strictly either `INDIVIDUAL_BIDDER` or `DEALER_BIDDER`)*:
  - Must be verified by an Admin (`verification_status = 'VERIFIED'`, plus an unexpired tax card for Dealers) before joining sessions or bidding (see [`verification_status`](#verification_status-bidder) below). `SINGLE_VEHICLES` sessions are open to verified `INDIVIDUAL` and `DEALER` bidders; `BULK_AND_SCRAP` sessions are open to verified `DEALER` bidders only.
  - Register for a `SCHEDULED` session (`PARTICIPATES_IN`, strictly before `start_time`) by paying the session's `DEPOSIT`.
  - Bid in `LIVE` sessions respecting `min_bid_increment`. Self-outbidding is rejected (`409`) by default unless explicitly confirmed (`confirmSelfOutbid: true`). Public bid history is anonymized (no bidder identity exposed).
  - Pay 30% down payment and 70% final balance before their respective `due_date`s.
  - Download `RELEASE_PASS` for each fully `PAID` listing.

---

## 2. Canonical State Machines

### `account_status` (`USERS`)

| Status | Meaning | Login session? | Allowed Next States |
| :--- | :--- | :--- | :--- |
| `ACTIVE` | Normal account; full access for its role. | Yes (full) | `SUSPENDED`, `BANNED` (Admin); `DEFAULTED` (System) |
| `SUSPENDED` | Temporarily locked out by an Admin. | No (`403`) | `ACTIVE` (`REACTIVATE_USER`), `BANNED` (`BAN_USER`) |
| `BANNED` | Locked out by an Admin pending offline resolution. | No (`403`) | `ACTIVE` (`RESTORE_BANNED_USER`) |
| `DEFAULTED` | Set by the System when a winning Bidder misses an installment `due_date` (`AUTO_DEFAULT_BIDDER`). | Yes (**read-only**) | `ACTIVE` (`RESTORE_DEFAULTED_USER`, after offline resolution) |

- **Admin status changes target `SELLER` and `BIDDER` accounts only** (any `ADMIN` target -> `403` in v1). Every status transition (`SUSPEND_USER`, `REACTIVATE_USER`, `BAN_USER`, `RESTORE_BANNED_USER`, `RESTORE_DEFAULTED_USER`) requires a non-empty `reason`.
- **`SUSPENDED` / `BANNED`:** The transition deletes all of the user's `user_sessions` in the same transaction, and both login and every authenticated request return `403`.
- **`DEFAULTED` (read-only self-service):** Sessions are **not** revoked, and the user can still log in. Allowed: `GET /api/auth/me`, `GET /api/users/me` (incl. default reason), `POST /api/auth/logout`, `POST /api/auth/logout-all`, and (from Phase 5) viewing own payments and downloading `RELEASE_PASS`es for already-`PAID` listings. Blocked with `403` by `requireActiveAccount`: every self-service mutation, incl. `change-password`, verification resubmission, session registration (deposits), bidding, and online installment payments.
- Every Admin/System transition writes `AUDIT_LOG` + `USER_LOG` (`previous_account_status` -> `new_account_status`) in the same transaction as the status change.

---

### `verification_status` (`BIDDER`)

| Status | Meaning | Allowed Next States |
| :--- | :--- | :--- |
| `PENDING` | Registered or resubmitted; awaiting Admin review. | `VERIFIED`, `REJECTED` (Admin); `PENDING` (Bidder resubmits) |
| `VERIFIED` | Approved by an Admin; may join sessions and bid. | `REJECTED` (Admin revocation); `EXPIRED` (System, `DEALER` only); `PENDING` (Dealer whose tax card date already passed resubmits) |
| `REJECTED` | Rejected by an Admin with a mandatory `reason`. | `PENDING` (Bidder resubmits) |
| `EXPIRED` | `DEALER` tax card expired (`DEALER` only; enforced by DB `CHECK`). | `PENDING` (Dealer resubmits with a renewed tax card) |

- **Admin review:** `PENDING -> VERIFIED` (`APPROVE_BIDDER_VERIFICATION`) is blocked for a `DEALER` whose `tax_card_expiry_date` < today (UTC). `PENDING | VERIFIED -> REJECTED` (`REJECT_BIDDER_VERIFICATION`) requires a `reason`, stored in `audit_log.action_description` and shown to the Bidder via `GET /api/users/me`.
- **System expiry:** `VERIFIED -> EXPIRED` (`EXPIRE_DEALER_TAX_CARD`, `actor_type = 'SYSTEM'`) applies to Dealers whose `tax_card_expiry_date < (now() AT TIME ZONE 'UTC')::date`. `requireVerifiedBidder` rejects an expired date immediately, even before the job runs.
- **Bidder resubmission:** `PENDING | REJECTED | EXPIRED` (or a `VERIFIED` Dealer with an already-passed tax card date) -> `PENDING` via `PATCH /api/users/me/verification`, which requires an `ACTIVE` account. Dealers must submit `taxCardExpiryDate` > today (UTC). A `VERIFIED` Bidder with valid documents gets `409`.
- Verification audit rows leave `previous_account_status` and `new_account_status` as `NULL` (the transition is described in `audit_log.action_description`).
- **Login vs. participation:** `PENDING`/`REJECTED`/`EXPIRED` Bidders still hold normal login sessions (to view status and resubmit). `requireVerifiedBidder` gates only session registration (`PARTICIPATES_IN`) and bidding (`BID`); installment payments use `requireRole('BIDDER')` so a Dealer whose tax card expires after winning can still settle.

---

### `session_status` (`AUCTION_SESSION`)

| Status | Meaning | Allowed Next States |
| :--- | :--- | :--- |
| `DRAFT` | Seller is preparing session and lots (hidden from bidders). | `PENDING_APPROVAL` |
| `PENDING_APPROVAL` | Submitted by Seller for Admin review. | `SCHEDULED`, `DRAFT` |
| `SCHEDULED` | Approved by Admin; visible to bidders, accepting deposit registrations. | `LIVE`, `CANCELLED` |
| `LIVE` | Opened automatically by System at `start_time`; accepting bids. | `SUSPENDED`, `CLOSED`, `CANCELLED` |
| `SUSPENDED` | Temporarily paused by Admin; bidding frozen. | `LIVE`, `CANCELLED` |
| `CLOSED` | Closed automatically by System at `end_time`. | *(terminal)* |
| `CANCELLED` | Cancelled by Admin; frees active lots to `AVAILABLE` and marks held deposits `ELIGIBLE`. | *(terminal)* |

> Extending a session updates `end_time` while `LIVE` or `SUSPENDED` (logged in `SESSION_LOG`).

---

### `listing_status` (`AUCTION_LISTING`)

| Phase | Status | Meaning |
| :--- | :--- | :--- |
| **Bidding** | `SCHEDULED` | Session approved; waiting for `start_time`. |
| | `LIVE` | Session is `LIVE`; accepting bids. |
| | `PENDING_APPROVAL` | Session closed with >= 1 bid; waiting for Seller decision. |
| **Settlement** | `AWAITING_DOWN_PAYMENT` | Seller approved winner; waiting for 30% down payment. |
| | `AWAITING_FINAL_PAYMENT` | 30% paid; waiting for 70% final balance. |
| **Terminal** | `PAID` | Both 30% and 70% paid; `RELEASE_PASS` eligible/issued. |
| | `UNSOLD` | Session closed with 0 bids. |
| | `REJECTED` | Seller rejected the winning bid. |
| | `DEFAULTED` | Winner missed a `due_date` on 30% or 70% payment. |
| | `CANCELLED` | Admin cancelled the parent session. |

---

### `lot_status` (`LOT`) & Synchronization Rule

| `lot_status` | Meaning |
| :--- | :--- |
| `AVAILABLE` | In a yard and ready to be assigned to an `AUCTION_LISTING` (new or relistable). |
| `LISTED` | Attached to a non-terminal `AUCTION_LISTING`. |
| `SOLD` | Winner completed full settlement (`listing_status = 'PAID'`). Terminal. |

**Sync rule (must happen in the same DB transaction):**
- `listing_status` in `SCHEDULED`, `LIVE`, `PENDING_APPROVAL`, `AWAITING_DOWN_PAYMENT`, `AWAITING_FINAL_PAYMENT` -> `lot_status = 'LISTED'`
- `listing_status = 'PAID'` -> `lot_status = 'SOLD'`
- `listing_status` in `UNSOLD`, `REJECTED`, `DEFAULTED`, `CANCELLED` -> `lot_status = 'AVAILABLE'`

---

### `item_status` (`ITEM`)

| `item_status` | Meaning | Allowed Next States |
| :--- | :--- | :--- |
| `IN_YARD` | Asset is stored at its `STORAGE_SITE` (default on creation; read-only via inventory endpoints). | `RELEASED` |
| `RELEASED` | Listing settled and `RELEASE_PASS` issued by Seller (Phase 5). | *(terminal)* |

---

### `payment_status` (`PAYMENT`) & `refund_status` (`PARTICIPATES_IN`)

- **`PAYMENT.payment_status`** *(tracks the money transaction)*:
  - `PENDING`: Installment row (`DOWN_PAYMENT` or `FINAL_BALANCE`) awaiting payment before `due_date`.
  - `PAID`: Payment confirmed. (Deposits stay `PAID` once collected.)
  - `OVERDUE`: `due_date` expired while `PENDING`; triggers the default and sets the Bidder to `DEFAULTED`.
  - `FORFEITED`: Already-paid 30% down payment forfeited when the lot's 70% balance goes `OVERDUE` (or when another unsettled lot in the same session defaults).
  - `CANCELLED`: Un-due `PENDING` installment cancelled when its listing defaults (e.g., 70% cancelled after 30% goes `OVERDUE`, or cascaded same-session default).
- **`PARTICIPATES_IN.refund_status`** *(tracks the Pure Security Hold deposit)*:
  - `HELD` -> `ELIGIBLE` -> `REFUNDED` (when 0 lots won, or all won lots in the session are `PAID` or `REJECTED` with zero defaults; also `ELIGIBLE` if the session is `CANCELLED`).
  - `HELD` -> `FORFEITED` (on any payment default in that session).

---

## 3. Pure Security Hold & 30% / 70% Settlement

1. **Session Entry:** Paying the session deposit creates `PAYMENT` (`payment_type = 'DEPOSIT'`, `session_id` set, `listing_id = NULL`, `due_date = NULL`, `payment_status = 'PAID'`) and sets `PARTICIPATES_IN.refund_status = 'HELD'`. The deposit is **never deducted** from lot prices.
2. **Winner Approval:** When Seller approves a winning bid, `listing_status` moves to `AWAITING_DOWN_PAYMENT` and the system creates the 30% (`DOWN_PAYMENT`) and 70% (`FINAL_BALANCE`) `PAYMENT` rows with `payment_status = 'PENDING'` and their `due_date`s.
3. **Full Settlement:** Paying 30% moves `listing_status` to `AWAITING_FINAL_PAYMENT`. Paying 70% moves `listing_status` to `PAID`, `LOT.lot_status` to `SOLD`, and enables `RELEASE_PASS` issuance.
4. **Default & Automated Account Restriction:** If `due_date` expires on either installment:
   - Overdue `PAYMENT.payment_status` -> `OVERDUE` (any paid 30% on that lot -> `FORFEITED`; any un-due `PENDING` installment -> `CANCELLED`).
   - `AUCTION_LISTING.listing_status` -> `DEFAULTED`; `LOT.lot_status` -> `AVAILABLE`.
   - Any other unsettled (`AWAITING_DOWN_PAYMENT` / `AWAITING_FINAL_PAYMENT`) won listings for the same Bidder in the **same session** cascade-default in the same transaction (`listing_status = 'DEFAULTED'`, `lot_status = 'AVAILABLE'`, paid 30% -> `FORFEITED`, un-due `PENDING` -> `CANCELLED`). `PENDING_APPROVAL` listings cannot be approved while the Bidder is non-`ACTIVE`, letting the Seller reject them to free the lots; separate sessions are untouched.
   - `PARTICIPATES_IN.refund_status` -> `FORFEITED`.
   - `USER.account_status` -> `DEFAULTED` (when `ACTIVE`; never downgrades `SUSPENDED` or `BANNED`; read-only access; sessions are kept), logged in `AUDIT_LOG` (`actor_type = 'SYSTEM'`, `AUTO_DEFAULT_BIDDER`) + `USER_LOG`.
   - Other lots in the same session already `PAID` **retain** their `SOLD` status and valid `RELEASE_PASS` (or eligibility to have one issued), which the `DEFAULTED` Bidder can still view/download.
   - Default resolution happens offline; only an Admin can restore the account (`DEFAULTED -> ACTIVE`, `RESTORE_DEFAULTED_USER`, `actor_type = 'ADMIN'`).
