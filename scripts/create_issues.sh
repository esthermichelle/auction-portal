#!/usr/bin/env bash
# Creates GitHub issues ONCE. Safe to re-run: skips titles that already exist.
# Usage:  REPO=owner/name bash scripts/create_issues.sh      (add DRY_RUN=1 to preview)
set -euo pipefail

REPO="${REPO:?Set REPO=owner/name}"
DIR="$(cd "$(dirname "$0")" && pwd)"
USERS="$DIR/github_usernames.txt"

# 1) usernames file must be filled in
if grep -v '^[[:space:]]*#' "$USERS" | grep -qE '=[[:space:]]*(REPLACE_ME)?[[:space:]]*$'; then
  echo "ERROR: github_usernames.txt still has an empty or placeholder value." >&2; exit 1
fi

declare -A U
while IFS='=' read -r k v; do
  k="${k%%[[:space:]]*}"; k="${k##[[:space:]]}"
  v="${v//$'\r'/}"; v="${v##[[:space:]]}"; v="${v%%[[:space:]]}"
  [[ -z "$k" || "$k" == \#* ]] && continue
  U["$k"]="$v"
done < "$USERS"

echo "loaded keys: ${!U[*]}"

# 3) make sure the labels we use exist (safe if they already do)
for l in setup docs backend frontend testing settlement; do
  gh label create "$l" --repo "$REPO" --force >/dev/null 2>&1 || true
done

# 4) titles that already exist (open or closed)
existing=$(gh issue list --repo "$REPO" --state all --limit 500 --json title --jq '.[].title')

add_issue() {  # add_issue "Title" assignee-key "label[,label]"   (issue body is read from stdin)
  local title="$1" key="$2" label="${3:-}"
  local body; body="$(cat)"
  body+=$'\n\n---\n'"Rules: \`docs/BUSINESS_RULES.md\`. Branch: \`feature/<module>-<short-name>\`. Open a PR that says \"Closes #<this issue>\". Never push to \`main\`."
  local user="${U[$key]:-}"
  if [[ -z "$user" ]]; then
    echo "ERROR: unknown assignee key '$key'. Keys in the file: ${!U[*]}" >&2; exit 1
  fi
  if grep -qxF -- "$title" <<<"$existing"; then echo "skip (exists): $title"; return; fi
  if [[ "${DRY_RUN:-0}" == "1" ]]; then echo "would create: $title -> @$user [$label]"; return; fi
  local args=(--repo "$REPO" --title "$title" --body "$body" --assignee "$user")
  [[ -n "$label" ]] && args+=(--label "$label")
  gh issue create "${args[@]}"
}

# ---- issues. Keys must match github_usernames.txt: amrshahin, esther, Malak, amrMahmoud ----
# Order = creation order = issue numbers (#1, #2, ...) if the repo has no issues yet.

# ======================= SETUP AND DOCS =======================

add_issue "Repo setup: push starter, branch protection, PR template" amrshahin "setup" <<'BODY'
## Goal
Get the team working from one clean, protected repository.

## Tasks
- Push the starter project (`auction-portal.zip`) to `main`.
- Check that `.github/pull_request_template.md` shows up when a PR is opened.
- Enable branch protection on `main`: pull request required, direct pushes blocked. A private repo on a free GitHub plan cannot do this. In that case write the team rule in the README and follow it.
- Make sure every member accepted the invitation (the issue script refuses to run otherwise).
- Every member clones, creates the `auction_portal` database, copies `.env.example` to `.env`, runs `npm install` and `npm run migrate`, and opens `http://localhost:4000/test`.

## Acceptance criteria
- [ ] Nobody can push straight to `main` (or the rule is written in the README).
- [ ] All 4 members ran `npm run migrate` successfully and got `{ ok: true }` from `/test`.
BODY

add_issue "Update ERD v5 to match the final schema" Malak "docs" <<'BODY'
## Goal
The diagram must match `backend/migrations/001_init.sql` exactly.

## Edits to make in `docs/auction_portal_ERD_v5-final.drawio`
- ITEM_SESSION / WINS: add `outcome` (open, unsold, won, returned_to_fresh_auction), `win_status` (awaiting_approval, approved, paid, defaulted, rejected), `approval_due_at`, `payment_deadline`.
- APPROVES_WINNER: `approved_by` can be a Seller or an Admin.
- PAYMENT: add `payment_status`, `deposit_credit_applied`; remove `due_date`; payment types are only `deposit` and `item_payment`.
- BID: rename `bid_timestamp` to `created_at`.
- PARTICIPATES_IN: `refund_status` values are held, refunded, forfeited, applied.
- AUDIT_LOG: add a third subtype WIN_LOG (targets one listing, with previous and new win status).
- AUCTION_SESSION: `session_status` values are scheduled, open, closing, settled, cancelled.
- Use `Starting Price` and `Minimum Bid Increment` everywhere. Never "Minimum Bid".

## Acceptance criteria
- [ ] Every table and column in `001_init.sql` appears in the ERD, and the reverse.
- [ ] New `.drawio` file committed to `docs/` (keep the old one in git history).
BODY

add_issue "Seed script backend/scripts/seed.js" amrshahin "backend" <<'BODY'
## Goal
Create the first users so the system can be used and tested. `002_seed.sql` only has storage sites and a government body.

## Tasks
- Run after `npm run migrate`. Use `bcryptjs` for password hashes.
- Create 1 admin, 1 seller, 2 individual bidders and 1 dealer bidder (dealer `tax_card_expiry_date` in the future). Insert `app_user` first, then the role tables (`admin`, `seller`, `bidder` + `individual_bidder` / `dealer_bidder`) in one transaction.
- Make bidders `verification_status = 'approved'` so they are eligible.
- Idempotent: running it twice must not fail or duplicate users (`ON CONFLICT DO NOTHING`).
- Passwords come from env or a fixed dev password printed to the console. Never commit real secrets.

## Acceptance criteria
- [ ] `node backend/scripts/seed.js` works on a freshly migrated database and a second run changes nothing.
- [ ] The admin exists (audit log rows need a real admin).
BODY

add_issue "Demo data 003_demo.sql for the presentation" amrMahmoud "backend,docs" <<'BODY'
## Goal
A ready demo of the whole auction lifecycle for the final presentation.

## Scenarios to include
1. A normal win: paid in full, deposit applied to the final payment, Release Pass issued.
2. A partial default: winner pays one item, misses the deadline on another, deposit forfeited, defaulted item returned to a fresh auction.
3. A Seller rejection: item returned, no forfeiture, deposit refunded when the last obligation ends in rejection.
4. An unsold item (no bids).
5. A fresh auction of a defaulted item in a new session, where the defaulter cannot bid.

## Important: the database triggers force this order
- Create the session as `scheduled`, then set it `open`, with `start_time` in the past and `end_time` in the future.
- Insert the listings (`starting_price` must be greater than the deposit).
- For each bidder: insert the `participates_in` row and a **paid** deposit payment for exactly the deposit amount.
- Then insert bids. Each bid must be at least the current highest plus the increment.
- Then move the session to `closing`, set the winner fields, approve, pay, and so on.
- To simulate a missed deadline, insert the approval with `approval_date` and `payment_deadline` already in the past.

## Acceptance criteria
- [ ] Loads on a clean database after `001` and `002` with no errors.
- [ ] Each scenario above is visible in the data (`win_status`, `refund_status`, `outcome`).
BODY

add_issue "Report: settlement feature write-up (EN and AR)" Malak "docs" <<'BODY'
## Goal
Document the extra logic feature, Auction Settlement and Default Recovery, for the report.

## Content
- Purpose and actors (Admin, Seller, Bidder).
- Session state machine: scheduled, open, closing, settled (and cancelled).
- Win state machine: awaiting_approval, approved, paid / defaulted / rejected.
- The deposit outcome table: held, refunded, forfeited, applied, with the rule for each case.
- Process Defaults flow and why it is idempotent (conditional updates and row locks).
- The constraints enforced in the database vs in the services (see `PROJECT_DECISIONS_AND_PLAN.md`, section 2).
- Include a diagram for each state machine.

## Acceptance criteria
- [ ] English and Arabic versions in `docs/`.
- [ ] Matches `docs/BUSINESS_RULES.md` with no contradictions.
BODY

# ======================= BACKEND FOUNDATION =======================

add_issue "Auth module: register, login, JWT" amrshahin "backend" <<'BODY'
## Goal
Registration and login with role-aware JWT tokens. Everything else depends on this.

## Tasks (`backend/src/modules/auth`)
- `POST /api/auth/register` for bidders only (individual or dealer). Sellers and the Admin are created by the seed script or by an Admin.
- Insert `app_user` plus `bidder` plus `individual_bidder` or `dealer_bidder` in **one transaction**.
- `POST /api/auth/login`: check the bcrypt hash, refuse non-`active` accounts, return a JWT whose payload is `{ user_id, role }`.
- Validate input: `national_id` is 14 characters, dealer needs commercial and tax register numbers and a tax card expiry date.
- Duplicate username, email or national id returns 409, not 500.
- Use the existing `authenticate` and `requireRole` middleware. Keep controller / service / repository separation.

## Acceptance criteria
- [ ] A new bidder can register, log in and call a protected route.
- [ ] A bidder token gets 403 on an admin route.
- [ ] Passwords are never stored or returned in plain text.
BODY

add_issue "Eligibility check service (Feature 3)" amrshahin "backend" <<'BODY'
## Goal
One reusable function that decides whether a bidder may take part in an auction session. This is logic only.

## Rules
- `app_user.account_status = 'active'`
- `bidder.verification_status = 'approved'`
- For dealers: `tax_card_expiry_date` must be later than the session `end_time`.

## Tasks
- `checkEligibility(bidderId, sessionId, client?)` returns `{ eligible: boolean, reasons: string[] }`, with a clear reason for each failed rule.
- Used by registration and by the bid service before the database trigger runs.
- Unit tests: active and approved individual, suspended account, unverified bidder, dealer with an expired card, dealer whose card expires before the session ends.

## Acceptance criteria
- [ ] Every rule above has a passing and a failing test.
- [ ] Reasons are readable in both API responses and the UI.
BODY

add_issue "Users: verification review and account status (Admin)" amrshahin "backend" <<'BODY'
## Goal
Let the Admin verify bidders and manage account status, with an audit trail.

## Tasks
- Bidder submits their data for review: `verification_status` goes from `unsubmitted` to `pending`.
- Admin lists pending bidders and approves or rejects (`approved` / `rejected`).
- Admin changes `account_status` (`active`, `suspended`, `flagged`).
- Every Admin action writes `audit_log` (real `admin_id`) plus a `user_log` row (`target_user_id`, previous and new account status) **in the same transaction**. For a verification change, put the details in `action_description`.
- Fraud detection only flags to the Admin. The Admin decides. No automatic suspension.

## Acceptance criteria
- [ ] An account change and its audit rows commit or roll back together.
- [ ] A non-admin gets 403.
BODY

# ======================= BACKEND CORE FLOW =======================

add_issue "Items: cars, scrap, storage sites, government bodies" Malak "backend" <<'BODY'
## Goal
Manage the assets that get auctioned.

## Tasks (`modules/items`)
- Create and edit items. `item` plus its `car` or `scrap` row in **one transaction**. `item_type` must match the subtype row.
- List and read storage sites and government bodies (needed for the forms).
- `item_status` is managed by the system (`available`, `listed`, `sold`, `withdrawn`). It is not freely editable by users.
- Withdrawing is allowed only when the item has no live listing.
- Items cannot be deleted once they have listings (database foreign keys block it). Withdraw instead.
- `GET /api/items` already exists as the pattern example. Extend it.

## Acceptance criteria
- [ ] Creating a car with a missing subtype field rolls back the whole item.
- [ ] Only a Seller or Admin can create or edit items.
BODY

add_issue "Sessions: create sessions and list items for auction" Malak "backend" <<'BODY'
## Goal
Sellers prepare auction sessions and put items into them.

## Tasks (`modules/sessions`)
- Seller creates a session: `start_time`, `end_time`, `deposit_amount`. It starts as `scheduled`.
- Seller adds `item_session` rows with `starting_price` and `min_bid_increment`. The database rejects `starting_price <= deposit_amount`: return a clear 400 message.
- One live listing per item at a time (database unique index). Return 409 if the item is already listed.
- Opening: the database allows `scheduled -> open`. **Decide in the PR who triggers it** (suggested: the session's Seller or an Admin) and document it.
- A session can be cancelled only while `scheduled`. Return 400 for an open session.
- Fresh auction: when an item comes back (`outcome = returned_to_fresh_auction` or `unsold`), the Seller creates a **new** session and adds the item again. No special table is needed.
- List and read sessions with their listings.

## Acceptance criteria
- [ ] All error cases above return clear messages, not raw SQL errors.
- [ ] A Seller can only change their own sessions.
BODY

add_issue "Registration with deposit (one transaction)" Malak "backend" <<'BODY'
## Goal
A bidder joins a session by paying the session deposit once.

## Tasks
- `POST /api/sessions/:id/register`: run the eligibility check first.
- In **one transaction**: insert a `deposit` payment with `amount = deposit_amount`, `payment_status = 'paid'` and `payment_date`, then insert the `participates_in` row (`refund_status = 'held'`). The payment gateway is simulated for this project.
- Second registration for the same session returns 409 (unique index).
- Registration is allowed only before the session ends.
- The deposit is **per session**, not per item.

## Acceptance criteria
- [ ] A bidder who has not registered cannot bid (database rule).
- [ ] If the payment insert fails, no `participates_in` row remains.
BODY

add_issue "Place bid and bid history" amrMahmoud "backend" <<'BODY'
## Goal
Fair, concurrency-safe bidding.

## Tasks (`modules/bids`)
- `POST /api/bids` `{ item_id, session_id, bid_amount }`: run the eligibility check, then insert. The database trigger enforces everything else.
- Do **not** pre-check the current highest bid in the service. The trigger locks the listing row; a pre-check would create a race.
- Map the database errors to clear 400/403 messages: below the minimum (increment), session not open or outside its time window, listing no longer open, no paid deposit, bidder defaulted on this item.
- Equal bids are rejected.
- `GET` bid history per listing (use the index order: amount desc, `created_at`, `bid_id`) and the current highest bid (view `item_session_current_bid`).
- Never accept `created_at` from the client.

## Acceptance criteria
- [ ] Two simultaneous bids of the same amount: one succeeds, one is rejected.
- [ ] A bid on a closed session or by a defaulter is rejected with a readable message.
BODY

# ======================= SETTLEMENT FEATURE =======================

add_issue "Settlement: close session (Admin, idempotent)" esther "backend,settlement" <<'BODY'
## Goal
The Admin closes a session. The system picks winners, marks unsold items and refunds everyone who won nothing.

## Flow (all in ONE transaction)
1. `SELECT ... FROM auction_session WHERE session_id = $1 FOR UPDATE`.
2. If the status is not `open`, change nothing and return the current state (closing twice must **never** repeat refunds). Admin only.
3. `open -> closing`.
4. For each listing, the winner is the highest `bid_amount`. Tie-break (should not happen): earliest `created_at`, then smallest `bid_id`.
   - Winner found: set `winner_id`, `winning_price`, `win_date = now()`, `win_status = 'awaiting_approval'`, `approval_due_at = win_date + 3 days`, `outcome = 'won'`.
   - No bids: `outcome = 'unsold'`, and `item.item_status` back to `available`.
5. Every registered bidder with **no** wins (including bidders who never bid): `refund_status = 'refunded'`, only `WHERE refund_status = 'held'`.
6. Winners' deposits stay `held`.
7. `closing -> settled`. SETTLED means winners picked and non-winners refunded. It does not wait for payment.
8. Write `audit_log` (real `admin_id`) plus a `session_log` row (previous and new status).
9. Commit.

## Notes
- The 3-day number comes from config (`APPROVAL_TIMEOUT_DAYS`), not hard-coded.
- The database does not stop an early close. **Decide in the PR** whether closing before `end_time` is allowed, and document it.

## Acceptance criteria
- [ ] Closing twice: the second call changes nothing and writes no second audit row.
- [ ] A bidder who won nothing is refunded; a winner is not.
- [ ] Unsold items are excluded from the "every item has a winner" condition.
BODY

add_issue "Settlement: winner approval (Seller), escalation and Admin on behalf" esther "backend,settlement" <<'BODY'
## Goal
Each item's winner is approved or rejected separately, with a 3-day Seller timeout and Admin escalation.

## Tasks
- Seller lists their pending wins and approves or rejects **each item separately**. A Seller can only act on their own sessions.
- **Approve:** `win_status = 'approved'`, `approval_status = 'approved'`, `approved_by`, `approval_date = now()`, `payment_deadline = approval_date + 7 days` (config `PAYMENT_DEADLINE_DAYS`). The payment deadline starts only here.
- **Reject:** `win_status = 'rejected'`, `approval_status = 'rejected'`, `outcome = 'returned_to_fresh_auction'`, `item.item_status = 'available'`. Rejection is not a default: **no forfeiture**. Then call the deposit outcome service for that bidder and session.
- **Escalation:** an Admin endpoint listing wins where `win_status = 'awaiting_approval' AND approval_due_at <= now()`. This is a query, not a stored status.
- **Admin on behalf of the Seller:** approve or reject with the same effects (`approved_by` = the admin). Every such action also writes `audit_log` plus `win_log` (previous and new win status) in the same transaction.
- A decision cannot be changed afterwards (the database blocks it).

## Acceptance criteria
- [ ] The payment deadline is exactly approval time plus 7 days.
- [ ] A rejected item has no forfeiture and is available for a new session.
- [ ] Admin actions always leave an audit trail with the real `admin_id`.
BODY

add_issue "Settlement: deposit outcome service" esther "backend,settlement" <<'BODY'
## Goal
One function that decides what happens to a bidder's session deposit, used by close session, rejection, payment and Process Defaults.

## Function
`resolveDeposit(bidderId, sessionId, client)`: read all of the bidder's wins in that session and update `participates_in.refund_status` **only `WHERE refund_status = 'held'`** (final values never change).

| Situation | Result |
|---|---|
| Any win is `defaulted` | `forfeited` |
| Some win still `awaiting_approval` or `approved` | stays `held` |
| All wins `rejected` | `refunded` |
| All resolved, a payment used the deposit credit | `applied` |
| All resolved, nothing used the credit (last obligation ended in rejection) | `refunded` |

## Notes
- A deposit is never both applied and forfeited.
- Accept an optional `client` so callers keep it inside their transaction.

## Acceptance criteria
- [ ] Unit tests for every row of the table above, plus: pays A, rejects B, pays C (applied) and pays A, then B is rejected (refunded).
- [ ] Calling it twice gives the same result and changes nothing the second time.
BODY

add_issue "Payments: item payment and deposit credit on the final payment" amrMahmoud "backend,settlement" <<'BODY'
## Goal
Winners pay each item at full price. The session deposit is credited only on their **final** payment.

## Tasks (`modules/payments`)
- `POST` item payment `{ item_id, session_id }` by the winner. All item payments are full price, one `item_payment` per win (no installments).
- One transaction:
  1. Lock the bidder's `participates_in` row (`FOR UPDATE`) and the listing.
  2. Check the win is `approved` and the deadline has not passed (the database enforces both, but give a clear message).
  3. Is this the **final** obligation? Yes if every other win of this bidder in this session is `paid` or `rejected`, and none is `awaiting_approval`, `approved` or `defaulted`.
  4. If final and the deposit is still `held`: `deposit_credit_applied = deposit_amount` and `amount = winning_price - deposit_amount`. Otherwise credit 0 and `amount = winning_price`. (`amount + credit` must equal `winning_price`.)
  5. Insert the payment as `paid`, set the win `paid`, set `item.item_status = 'sold'`.
  6. If a credit was used, set `refund_status = 'applied'`.
- Late payments are refused by the database after `payment_deadline`, even before Process Defaults runs.
- If any other item was defaulted, the deposit is already forfeited: pay full price and apply no credit.

## Depends on
"Settlement: deposit outcome service".

## Acceptance criteria
- [ ] Paying the last of 3 items applies the credit exactly once.
- [ ] Paying after the deadline is rejected.
- [ ] A bidder cannot pay for someone else's win.
BODY

add_issue "Release Pass issuance" amrMahmoud "backend" <<'BODY'
## Goal
Issue the pass that lets a winner collect a paid item.

## Tasks
- The Seller issues a Release Pass **only** for a win with `win_status = 'paid'`. The database trigger enforces it; return a clear message.
- Unique `release_pass_code`. `approved_by` is the session's Seller. One pass per win.
- Status flow: `pending`, `approved`, `collected`, with `revoked` as an exception.
- The bidder can view their passes.
- Items already paid keep their pass even if the same bidder defaults on another item (partial default).

## Acceptance criteria
- [ ] Issuing a pass for an unpaid win is rejected.
- [ ] A paid item of a partially defaulting winner still gets its pass.
BODY

add_issue "Settlement: Process Defaults (Admin)" esther "backend,settlement" <<'BODY'
## Goal
The Admin manually processes winners who missed their payment deadline. This is **not** a background job.

## Flow (ONE transaction)
1. Select wins with `win_status = 'approved' AND payment_deadline < now()` using `FOR UPDATE`, ordered by `(item_id, session_id)` to avoid deadlocks.
2. For each win:
   - `UPDATE item_session SET win_status = 'defaulted', outcome = 'returned_to_fresh_auction' ... WHERE win_status = 'approved'`. If it updates 0 rows, skip it (already handled).
   - Set any leftover `pending` payment of that win to `failed`.
   - Forfeit the deposit: `UPDATE participates_in SET refund_status = 'forfeited' WHERE ... AND refund_status = 'held'`. The deposit may already be forfeited by an earlier default on another item.
   - `item.item_status = 'available'`.
   - Write **its own** `audit_log` plus `win_log` (previous `approved`, new `defaulted`). One pair per win, never one shared log.
3. Commit and return a summary of what changed.

## Rules to respect
- Re-listing depends on the **win** update, not on the deposit update.
- A default on one item does not cancel the bidder's other approved items; their deadlines stay valid but the deposit is already forfeited.
- Items the winner already paid stay theirs with their Release Pass.
- The defaulter can never bid on that same item again (database rule). A new session and a new deposit are needed for the fresh auction.

## Acceptance criteria
- [ ] Running it twice: the second run changes nothing and writes no audit rows.
- [ ] A winner with 3 wins who paid 1 and missed 2: deposit forfeited once, 2 audit pairs, 1 item stays paid.
- [ ] Only an Admin can run it.
BODY

add_issue "Audit log read endpoints (Admin)" esther "backend" <<'BODY'
## Goal
Admins can see who did what.

## Tasks
- List `audit_log` with filters (admin, action type, date range) and paging.
- Join the subtype row (`user_log`, `session_log` or `win_log`) to show the target and the previous and new status.
- Admin only.
- Every audit row has exactly one subtype (a deferred database constraint enforces it, so always insert the pair in one transaction).

## Acceptance criteria
- [ ] Close session, approve on behalf and Process Defaults all appear with the correct `admin_id`.
BODY

add_issue "Integration tests for settlement and bidding flows" amrMahmoud "testing" <<'BODY'
## Goal
Prove the rules hold against a real PostgreSQL database, not mocks.

## Cases to cover
- Close session twice: no duplicate refunds or audit rows.
- Mixed outcomes: pays A, Seller rejects B, pays C (deposit applied once); pays A then B rejected (deposit refunded).
- Partial default: deposit forfeited, paid items keep their Release Pass, only the unpaid item returns.
- Late payment refused after the 7-day deadline.
- Seller timeout: the win appears in the escalation list; Admin approves on behalf with an audit row.
- Defaulter cannot bid on the same item but can bid on others.
- Two concurrent equal bids: exactly one succeeds.
- A bid with no paid deposit, after the session end, or below the increment is rejected.
- Process Defaults run twice is idempotent.

## Acceptance criteria
- [ ] One command runs the whole suite against a throwaway database.
- [ ] Tests are listed in the README.
BODY

# ======================= FRONTEND =======================

add_issue "Frontend foundation: Vite app, routing, API client, auth" amrshahin "frontend" <<'BODY'
## Goal
A working React shell that talks to the API.

## Tasks
- Put the Vite React app in `frontend/`.
- API client with the base URL from env and the JWT attached to every request.
- Login and register pages, an auth context and protected routes by role (bidder, seller, admin).
- Shared components: error messages, loading states, confirm dialog.
- Show database rule errors as readable messages.

## Acceptance criteria
- [ ] Log in as each role and land on the right home page.
- [ ] An unauthorized page redirects.
BODY

add_issue "Bidder UI: browse, register, bid, my wins and payments" amrMahmoud "frontend" <<'BODY'
## Goal
Everything a bidder needs.

## Screens
- Browse sessions and listings with the starting price, minimum bid increment and current highest bid.
- Register for a session (shows the deposit amount and the eligibility result with reasons).
- Place a bid with clear error messages.
- My wins: approval status, payment deadline countdown, pay button, Release Pass.
- My deposits per session: held, refunded, forfeited or applied.

## Depends on
Frontend foundation, bidding, registration, payments.

## Acceptance criteria
- [ ] A bidder can go from browsing to a paid win in the UI.
BODY

add_issue "Seller UI: items, sessions, approve or reject winners" Malak "frontend" <<'BODY'
## Goal
Everything a seller needs.

## Screens
- Create items (car or scrap) and sessions, and add items to a session with the starting price above the deposit.
- Pending winners with the 3-day approval timer. Approve or reject each item separately.
- Re-list returned or unsold items in a new session.
- Issue Release Passes for paid items.

## Depends on
Frontend foundation, items, sessions, winner approval, Release Pass.

## Acceptance criteria
- [ ] A seller can run a full session from creation to Release Pass.
BODY

add_issue "Admin UI: close session, escalations, Process Defaults, audit log" esther "frontend,settlement" <<'BODY'
## Goal
The Admin console for the settlement feature.

## Screens
- Close a session with a confirm dialog that explains what happens (winners picked, non-winners refunded).
- Escalated approvals: wins past the 3-day Seller timeout, with approve and reject buttons.
- Process Defaults: preview the overdue wins, confirm, then show the summary of what changed.
- Verification review and account status.
- Audit log table with filters.

## Depends on
Frontend foundation and the matching backend issues.

## Acceptance criteria
- [ ] Every destructive Admin action asks for confirmation.
- [ ] Running Process Defaults twice shows "nothing to process" the second time.
BODY
