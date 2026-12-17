# Frontend Known Gaps & Tech Debt (`auction-portal/frontend`)

Actionable domain gaps, bugs, and maintainability debt identified in `frontend/src/`. See [architecture.md](./architecture.md) for system conventions.

---

## 1. Gaps vs. Domain Rules (`../domain-rules.md`)

- **Bidder post-auction APIs & installment model (`src/api/bidder.js`, `WinsPaymentsTab.jsx`, `PayModal.jsx`):** `fetchMyWins`, `payForWin`, `fetchMyReleasePasses`, and `fetchMyDeposits` still throw `ApiNotImplementedError` in live mode. The UI also models a single lump-sum `balanceDue` instead of the canonical **30% down payment** (`AWAITING_DOWN_PAYMENT`) + **70% final balance** (`AWAITING_FINAL_PAYMENT`) installment flow.
- **Registration allowed on `LIVE` sessions (`src/api/bidder.js` — `sessionAcceptsRegistrations`):** Enables registration for both `SCHEDULED` and `LIVE` (`OPEN`), whereas domain rules restrict registration to `SCHEDULED` sessions strictly before `start_time`.
- **Admin workspace stub (`src/pages/RoleHomePage.jsx`):** `/admin` is a placeholder; user creation/status management, bidder verification review, storage-site/government-body CRUD, and session approval/monitoring screens are not built yet.
- **Missing public & self-service screens (`src/App.jsx` — `HomeRedirect`):** `/` redirects unauthenticated users to `/login` (no unregistered public browsing yet). Bidder verification resubmission (`PATCH /api/users/me/verification`), password change, and `logout-all` have no UI.

---

## 2. Bugs & UX Inconsistencies

- **Divergent error formatting (`src/api/seller.js` — `getErrorMessage`, `src/pages/BidderDashboardPage.jsx` — `handleBidSubmit`):** `seller.js` defines its own `getErrorMessage` that drops `details[]` and `429` handling from `src/api/client.js`, and Seller views plus `BidderDashboardPage.handleBidSubmit` display raw `err.message`.
- **Seller modals dismissible mid-submit (`src/components/seller/*Modal.jsx`):** Seller modals omit `dismissible={!busy}` on `ModalFrame`, allowing dismissal while a mutation is in flight (unlike Bidder modals).
- **Double/misleading verify-pass error (`VerifyReleasePassForm` in `ReleasePassModal.jsx`, `ReleasePassesTab.jsx`):** Any verification failure shows the form's own error alert *and* calls `onVerified(null)`, causing `ReleasePassesTab` to render a second `"No matching release pass was found."` alert even on format or network errors.
- **Lazy yard dropdown (`src/components/seller/SellerLotsTab.jsx`):** Storage sites only load `onFocus` of the lot's yard `<select>`, so the first click initially shows only the lot's current yard.

---

## 3. Performance, Hygiene & Stale Docs

- **Seller N+1 fetches (`src/api/seller.js` — `fetchManagedSessions`, `src/pages/SellerDashboardPage.jsx`):** `fetchManagedSessions` fetches `GET /api/sessions/manage/:id` per session, and `SellerDashboardPage` calls `GET /api/listings/:id/release-pass` per `PAID` listing on every reload.
- **Bidder filter refetches (`src/pages/BidderDashboardPage.jsx`):** Every debounced search/status filter change re-fetches `/api/sessions` and `/api/users/me/participations` even though `bidder.js` filters client-side (unlike `SellerDashboardPage`, which fetches once).
- **Formatting, linting & test warnings:** Seller files use compacted single-line multi-statement formatting and there is no frontend ESLint/Prettier config (unlike `backend/eslint.config.js`). `src/pages/SellerDashboardPage.test.jsx` also logs React `act(...)` warnings during async updates.
- **Legacy CSS (`src/index.css`):** Retains unused or overridden early rules (`.app-header`, `.bidder-type-switcher`, `.field-error`, duplicate `.auth-card`/`.audit-*`).
- **Stale details in `frontend/README.md` & `RegisterPage.jsx`:** `frontend/README.md` hardcodes a stale test count and still claims `GET /api/sessions` only loads page 1 (now paginated via `fetchAllPages`), `ELIGIBLE` deposits display as `"Applied"` (actually `"Eligible for refund"` in `DepositsTab.jsx`), and email lowercases while typing (both `README.md` and `RegisterPage.jsx` comment say while typing, while the input trims and lowercases `onBlur`).
