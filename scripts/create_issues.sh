#!/usr/bin/env bash
set -euo pipefail

REPO="${REPO:?Set REPO=owner/name}"
DIR="$(cd "$(dirname "$0")" && pwd)"

for l in setup docs backend frontend testing settlement; do
  gh label create "$l" --repo "$REPO" --force >/dev/null 2>&1 || true
done

existing=$(gh issue list --repo "$REPO" --state all --limit 500 --json title --jq '.[].title')

add_issue() {
  local title="$1" label="${2:-}"
  local body
  body="$(cat)"

  if grep -qxF -- "$title" <<<"$existing"; then
    echo "skip (exists): $title"
    return
  fi

  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    echo "would create: $title [$label]"
    return
  fi

  local args=(--repo "$REPO" --title "$title" --body "$body")
  [[ -n "$label" ]] && args+=(--label "$label")
  gh issue create "${args[@]}"
}

add_issue "01 - Repository Setup and Team Environment" "setup" <<'BODY'
## Goal
Prepare the repository and development environment for all team members.

## Tasks
- Push the starter project to `main`.
- Check the pull request template.
- Configure branch protection on `main`, or document the team rule in the README if unavailable.
- Ensure all members have repository access.
- Clone the repository.
- Create the `auction_portal` database.
- Copy `.env.example` to `.env`.
- Run `npm install` and `npm run migrate`.
- Verify `http://localhost:4000/test`.

## Acceptance Criteria
- [ ] All members can access the repository.
- [ ] All members can migrate the database successfully.
- [ ] The test endpoint returns `{ ok: true }`.
BODY

add_issue "02 - Update ERD to Match the Final Database Schema" "docs" <<'BODY'
## Goal
Make the ERD match `backend/migrations/001_init.sql` exactly.

## Tasks
- Update AUCTION_LISTING / WINS with `listing_status`, `win_status`, `approval_due_at`, and `payment_deadline`.
- Keep LOT (`lot_status`) and AUCTION_LISTING separate: a lot can have many listings over time.
- Update APPROVES_WINNER so `approved_by` can be a Seller or Admin.
- Update PAYMENT with `payment_status` and `deposit_credit_applied`; remove `due_date`.
- Keep payment types limited to `deposit` and `item_payment`.
- Rename BID `bid_timestamp` to `created_at`.
- Update PARTICIPATES_IN refund status values.
- Add WIN_LOG as an AUDIT_LOG subtype.
- Update AUCTION_SESSION status values.
- Use Starting Price and Minimum Bid Increment consistently.

## Acceptance Criteria
- [ ] Every table and column matches the SQL schema.
- [ ] The updated draw.io file is committed.
BODY

add_issue "03 - Seed Script for Initial Users" "backend" <<'BODY'
## Goal
Create initial users required to test the system.

## Tasks
- Create 1 Admin, 1 Seller, 2 individual bidders, and 1 dealer bidder.
- Use `bcryptjs` for password hashing.
- Insert users and their role records in one transaction.
- Set bidders' verification status to `approved`.
- Make the script idempotent using `ON CONFLICT DO NOTHING`.
- Read passwords from environment variables or use documented development credentials.
- Never commit real secrets.

## Acceptance Criteria
- [ ] `node backend/scripts/seed.js` works after migration.
- [ ] Running it twice does not duplicate users.
- [ ] The Admin account exists.
BODY

add_issue "04 - Authentication Module: Register, Login and JWT" "backend" <<'BODY'
## Goal
Implement authentication with role-aware JWT tokens.

## Tasks
- Implement `POST /api/auth/register` for individual and dealer bidders.
- Create the required user and bidder records in one transaction.
- Implement `POST /api/auth/login`.
- Verify passwords using bcrypt.
- Reject accounts that are not active.
- Return JWT payload `{ user_id, role }`.
- Validate national ID and dealer registration information.
- Return 409 for duplicate username, email, or national ID.
- Use the existing authentication and role middleware.

## Acceptance Criteria
- [ ] A bidder can register and log in.
- [ ] Protected routes require authentication.
- [ ] A bidder receives 403 on Admin routes.
- [ ] Passwords are never stored or returned in plain text.
BODY

add_issue "05 - User Verification and Account Management" "backend" <<'BODY'
## Goal
Allow the Admin to review bidder verification and manage account status.

## Tasks
- Allow bidders to submit their information for review.
- Implement pending verification lists.
- Allow Admin approval and rejection.
- Support account statuses: `active`, `suspended`, `flagged`.
- Record Admin actions in `audit_log` and `user_log` in one transaction.
- Fraud detection only flags accounts for Admin review.

## Acceptance Criteria
- [ ] Verification status changes work correctly.
- [ ] Account status changes are recorded.
- [ ] Audit records commit or roll back with the related action.
- [ ] Non-admin users receive 403.
BODY

add_issue "06 - Eligibility Check Service" "backend" <<'BODY'
## Goal
Implement one reusable function to determine whether a bidder can participate in a session.

## Rules
- `app_user.account_status = 'active'`.
- `bidder.verification_status = 'approved'`.
- Dealer tax card expiry must be later than the session `end_time`.

## Tasks
- Implement `checkEligibility(bidderId, sessionId, client?)`.
- Return `{ eligible: boolean, reasons: string[] }`.
- Use it during registration and before placing bids.
- Add unit tests for eligible and ineligible bidders.

## Acceptance Criteria
- [ ] All eligibility rules are tested.
- [ ] Failure reasons are clear and readable.
BODY

add_issue "07 - Items Management: Cars, Scrap and Reference Data" "backend" <<'BODY'
## Goal
Manage auction assets and their related information.

## Tasks
- Implement item creation and editing.
- Insert ITEM and its CAR or SCRAP subtype in one transaction.
- Ensure `item_type` matches the subtype.
- List and read storage sites and government bodies.
- Manage lot statuses (`lot_status`): `available`, `listed`, `sold`, `withdrawn`.
- Ensure `item_type` matches `lot_type` (a lot never mixes cars and scrap).
- Allow withdrawal only when no live listing exists.
- Prevent deleting items that already have listings.
- Extend the existing `GET /api/items` implementation.

## Acceptance Criteria
- [ ] Item and subtype creation is atomic.
- [ ] Invalid subtype data rolls back the transaction.
- [ ] Only Sellers and Admins can create or edit items.
BODY

add_issue "08 - Auction Sessions and Listings Management" "backend" <<'BODY'
## Goal
Allow Sellers to create auction sessions and add items.

## Tasks
- Create sessions with `start_time`, `end_time`, and `deposit_amount`.
- Add listings with `starting_price` and `min_bid_increment`.
- Reject listings where `starting_price <= deposit_amount`.
- Prevent an item from having multiple live listings.
- Implement session opening: allowed for the session's Seller or an Admin only; log it in `session_log`.
- Allow cancellation only while the session is `scheduled`.
- Support fresh auctions by creating a new session for returned or unsold items.
- List and read sessions with their listings.

## Acceptance Criteria
- [ ] Session creation and listing work correctly.
- [ ] Invalid operations return readable errors.
- [ ] Sellers can only modify their own sessions.
BODY

add_issue "09 - Session Registration and Deposit Payment" "backend" <<'BODY'
## Goal
Allow eligible bidders to register for an auction session by paying its deposit.

## Tasks
- Implement `POST /api/sessions/:id/register`.
- Run the eligibility check before registration.
- In one transaction, insert a paid deposit payment and a PARTICIPATES_IN record.
- Set `refund_status = 'held'`.
- Reject duplicate registrations with 409.
- Allow registration only before the session ends.
- The deposit is per session, not per item.

## Acceptance Criteria
- [ ] Registration requires eligibility.
- [ ] A bidder cannot register twice.
- [ ] Failed payment insertion rolls back registration.
BODY

add_issue "10 - Bidding Module and Bid History" "backend" <<'BODY'
## Goal
Implement fair and concurrency-safe bidding.

## Tasks
- Implement `POST /api/bids`.
- Run the eligibility check before inserting a bid.
- Let the database trigger enforce bidding rules and concurrency.
- Map database errors to readable API responses.
- Reject equal bids.
- Implement bid history and current highest bid retrieval.
- Use the current-bid view (`item_session_current_bid`, or its renamed listing equivalent in `001_init.sql`).
- Never accept `created_at` from the client.

## Acceptance Criteria
- [ ] Concurrent equal bids result in only one successful bid.
- [ ] Invalid bids are rejected.
- [ ] Bid history is returned in the correct order.
BODY

add_issue "11 - Close Auction Session and Select Winners" "backend,settlement" <<'BODY'
## Goal
Allow the Admin to close a session, determine winners, mark unsold items, and refund non-winners.

## Flow
Perform everything in one transaction.

1. Lock the auction session using `SELECT ... FOR UPDATE`.
2. If the session is not `open`, return its current state without changing anything. The Admin may close before `end_time`; mark an early close clearly in `session_log`.
3. Change status from `open` to `closing`.
4. Select the highest bidder for each listing.
5. Use earliest `created_at`, then smallest `bid_id`, as tie-breakers.
6. Set winner information and `win_status = 'awaiting_approval'`.
7. Set `approval_due_at` to the win date plus 3 days.
8. Mark listings without bids as `unsold` (`listing_status`) and return their lots to `available`.
9. Refund registered bidders who won nothing.
10. Keep winners' deposits held.
11. Change session status to `settled`.
12. Write `audit_log` and `session_log`.
13. Commit.

## Acceptance Criteria
- [ ] Closing twice does not repeat refunds or audit records.
- [ ] Winners are not refunded.
- [ ] All bidders with no wins are refunded.
- [ ] Unsold listings are handled correctly.
BODY

add_issue "12 - Winner Approval, Rejection and Admin Escalation" "backend,settlement" <<'BODY'
## Goal
Allow Sellers and Admins to approve or reject each winning item separately.

## Tasks
- Allow Sellers to list and review their pending wins.
- Approve wins and set `payment_deadline` to approval time plus 7 days.
- Reject wins, set `listing_status = 'returned_to_fresh_auction'`, and return the lot to `available`.
- Rejection must not cause deposit forfeiture.
- Resolve the bidder's deposit after rejection.
- Allow Admins to view wins awaiting approval past the 3-day deadline.
- Allow Admins to approve or reject on behalf of Sellers.
- Record Admin actions in `audit_log` and `win_log`.
- Prevent changing a final decision.

## Acceptance Criteria
- [ ] Approval starts the 7-day payment deadline.
- [ ] Rejected items can be listed in a fresh auction.
- [ ] Rejection never causes forfeiture.
- [ ] Admin actions have audit records.
BODY

add_issue "13 - Deposit Outcome Service" "backend,settlement" <<'BODY'
## Goal
Implement a reusable service to determine the final outcome of a bidder's session deposit.

## Function
`resolveDeposit(bidderId, sessionId, client?)`

## Rules
- Any defaulted win means `forfeited`.
- Pending approval or payment obligations keep the deposit `held`.
- All wins rejected means `refunded`.
- All obligations resolved with deposit credit used means `applied`.
- All obligations resolved without credit use means `refunded`.

Only update records where `refund_status = 'held'`.

## Acceptance Criteria
- [ ] Every deposit outcome is covered by unit tests.
- [ ] Repeated calls do not change final outcomes.
- [ ] A deposit cannot be both applied and forfeited.
BODY

add_issue "14 - Item Payments and Deposit Credit" "backend,settlement" <<'BODY'
## Goal
Allow winners to pay for their items and apply the deposit credit only on the final payment.

## Tasks
- Implement item payment endpoint.
- Allow only the winner to pay.
- Require `win_status = 'approved'`.
- Reject payments after the payment deadline.
- Lock the participation and listing rows.
- Determine whether this is the bidder's final obligation.
- Apply the deposit credit only if the deposit is still held and this is the final payment.
- Record the payment and update win and item statuses in one transaction.
- Do not apply credit if the deposit has been forfeited.

## Acceptance Criteria
- [ ] Deposit credit is applied exactly once.
- [ ] Payment after the deadline is rejected.
- [ ] A bidder cannot pay for another bidder's win.
BODY

add_issue "15 - Release Pass Issuance and Collection" "backend" <<'BODY'
## Goal
Allow Sellers to issue Release Passes for paid items.

## Tasks
- Issue a pass only when `win_status = 'paid'`.
- Generate unique `release_pass_code`.
- Associate the pass with the session Seller.
- Support statuses: `pending`, `approved`, `collected`, and `revoked`.
- Allow bidders to view their passes.
- Preserve passes for paid items even if the bidder defaults on another item.

## Acceptance Criteria
- [ ] Unpaid wins cannot receive Release Passes.
- [ ] Paid items retain their Release Pass after partial default.
BODY

add_issue "16 - Process Defaults (Admin)" "backend,settlement" <<'BODY'
## Goal
Allow the Admin to manually process winners who missed their payment deadlines.

## Flow
Perform everything in one transaction.

1. Select overdue approved wins using `FOR UPDATE`.
2. Order selected wins by `listing_id`.
3. Change each eligible win from `approved` to `defaulted`.
4. Set its `listing_status` to `returned_to_fresh_auction`.
5. Mark leftover pending payments as failed.
6. Forfeit the bidder's held deposit.
7. Return the defaulted lot to `available`.
8. Write a separate `audit_log` and `win_log` pair for each processed win.
9. Return a summary of the changes.

## Rules
- Re-listing depends on the win update.
- A default on one item does not cancel other approved wins.
- Paid items remain owned by the winner and keep their Release Pass.
- A defaulter cannot bid on the same lot again.
- Fresh auctions require a new session and a new deposit.

## Acceptance Criteria
- [ ] Running Process Defaults twice does not duplicate changes or audit records.
- [ ] Partial defaults preserve already-paid items.
- [ ] Only Admins can run this operation.
BODY

add_issue "17 - Audit Log Read Endpoints" "backend" <<'BODY'
## Goal
Allow Admins to review system activity.

## Tasks
- List audit records with filters and pagination.
- Support filtering by Admin, action type, and date range.
- Join `user_log`, `session_log`, and `win_log`.
- Show targets and previous and new statuses.
- Restrict access to Admins.
- Ensure every audit record has exactly one subtype.

## Acceptance Criteria
- [ ] Session closure, Admin approvals, and Process Defaults appear correctly.
- [ ] Every record identifies the real Admin.
BODY

add_issue "18 - Demo Data for the Final Presentation" "backend,docs" <<'BODY'
## Goal
Create demo data covering the complete auction lifecycle.

## Scenarios
1. Normal win, full payment, deposit credit, and Release Pass.
2. Partial default with one paid item and one defaulted item.
3. Seller rejection with no forfeiture and deposit refund.
4. Unsold item with no bids.
5. Fresh auction of a defaulted item in a new session.

## Important Database Order
- Create sessions as `scheduled`, then open them.
- Insert listings with `starting_price > deposit_amount`.
- Register bidders and insert paid deposit payments.
- Insert valid bids.
- Close sessions and process winners.
- Approve, reject, pay, and process defaults as required.
- Use past approval and payment deadlines to simulate overdue cases.

## Acceptance Criteria
- [ ] Demo data loads after migrations and seed data.
- [ ] All five scenarios are represented correctly.
BODY

add_issue "19 - Settlement Feature Documentation (English and Arabic)" "docs" <<'BODY'
## Goal
Document Auction Settlement and Default Recovery for the project report.

## Content
- Purpose and actors.
- Session state machine.
- Win state machine.
- Deposit outcomes and their rules.
- Process Defaults flow and idempotency.
- Database constraints versus service-level rules.
- A diagram for each state machine.

## Acceptance Criteria
- [ ] English and Arabic documentation exists in `docs/`.
- [ ] Documentation matches `docs/BUSINESS_RULES.md`.
BODY

add_issue "20 - Integration Tests for Bidding and Settlement" "testing" <<'BODY'
## Goal
Verify system rules against a real PostgreSQL database.

## Cases
- Closing a session twice.
- Mixed payment and rejection outcomes.
- Partial default and Release Pass preservation.
- Late payment rejection.
- Seller approval timeout and Admin escalation.
- Defaulter bidding restrictions.
- Concurrent equal bids.
- Bidding without a paid deposit.
- Bidding after session end.
- Bids below the required increment.
- Repeated Process Defaults execution.

## Acceptance Criteria
- [ ] Tests run against a throwaway database.
- [ ] One command executes the complete integration test suite.
- [ ] Test instructions are documented in the README.
BODY

add_issue "21 - Frontend Foundation: Vite, Routing and Authentication" "frontend" <<'BODY'
## Goal
Create a React frontend that communicates with the backend API.

## Tasks
- Set up the Vite React application in `frontend/`.
- Implement an API client using an environment-based base URL.
- Attach JWT tokens to authenticated requests.
- Create login and registration pages.
- Implement authentication context.
- Add protected routes for Bidder, Seller, and Admin roles.
- Create shared error, loading, and confirmation components.
- Display database errors as readable messages.

## Acceptance Criteria
- [ ] Users can log in and reach the correct role dashboard.
- [ ] Unauthorized routes are protected.
BODY

add_issue "22 - Bidder Dashboard and Auction Interface" "frontend" <<'BODY'
## Goal
Build the complete bidder experience.

## Screens
- Browse auction sessions and listings.
- Display starting price, minimum bid increment, and highest bid.
- Register for sessions and display deposit information.
- Display eligibility results and reasons.
- Place bids.
- Display wins, approval status, and payment deadlines.
- Pay for won items.
- Display Release Passes.
- Display deposits and their statuses.

## Acceptance Criteria
- [ ] A bidder can browse, register, bid, and pay through the UI.
BODY

add_issue "23 - Seller Dashboard and Auction Management" "frontend" <<'BODY'
## Goal
Build the complete Seller experience.

## Screens
- Create and edit items.
- Create auction sessions.
- Add items to sessions.
- Display pending winning items.
- Approve or reject each item separately.
- Display approval deadlines.
- Re-list returned and unsold items in new sessions.
- Issue Release Passes for paid items.

## Acceptance Criteria
- [ ] A Seller can manage an auction session from creation to Release Pass issuance.
BODY

add_issue "24 - Admin Dashboard and Settlement Management" "frontend,settlement" <<'BODY'
## Goal
Build the Admin interface for account management and auction settlement.

## Screens
- Close auction sessions with a confirmation dialog.
- Review escalated approvals.
- Approve or reject wins on behalf of Sellers.
- Preview and process overdue defaults.
- Display Process Defaults results.
- Review bidder verification requests.
- Manage account statuses.
- Browse and filter audit logs.

## Acceptance Criteria
- [ ] Destructive actions require confirmation.
- [ ] Repeated Process Defaults execution displays that there is nothing to process.
- [ ] Admin operations display clear results.
BODY

add_issue "25 - Final System Testing and Presentation Preparation" "testing,docs" <<'BODY'
## Goal
Prepare the complete system for final delivery and presentation.

## Tasks
- Verify the complete auction lifecycle.
- Test all three user roles.
- Verify database constraints and API error handling.
- Run backend and frontend tests.
- Verify demo data.
- Prepare the final project documentation.
- Prepare presentation scenarios.

## Acceptance Criteria
- [ ] All major user flows work.
- [ ] All required tests pass.
- [ ] The project is ready for demonstration.
BODY