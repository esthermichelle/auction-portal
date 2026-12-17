# Frontend Architecture (`auction-portal/frontend`)

Conventions and boundaries for the **React 19** + **Vite 7** + **React Router 7** SPA (plain ESM JS/JSX, custom CSS, Vitest).  
Related: [domain-rules.md](../domain-rules.md) · [backend/architecture.md](../backend/architecture.md) · [backend/auth-spec.md](../backend/auth-spec.md) · [review.md](./review.md)

---

## 1. Stack, Scripts & Environment

- **Stack:** React 19, React Router 7, Vite 7, Vitest (`jsdom` + `@testing-library/react`). Plain ESM JS/JSX with no TypeScript, ESLint, or external CSS/state libraries.
- **Scripts:** `npm run dev` (`:5173`), `npm run build` (`dist/`), `npm run preview`, `npm test` (`vitest run`), `npm run test:watch`.
- **Optional env vars (`import.meta.env` / `vite.config.js`):**
  - `VITE_API_URL` — empty by default so `/api/...` stays same-origin via Vite's `/api` proxy (`VITE_API_PROXY_TARGET`, default `http://localhost:4000`, `changeOrigin: false`). Setting it switches to direct cross-origin requests (requires backend `CORS_ORIGINS`).
  - `VITE_BIDDER_MOCK=true` (+ optional `VITE_BIDDER_MOCK_VERIFICATION=VERIFIED`) and `VITE_SELLER_MOCK=true` — **dev-only** (`import.meta.env.DEV`); Vite tree-shakes both mock modules out of production builds.

---

## 2. Directory Layout

```text
frontend/
├── vite.config.js / vitest.config.js
└── src/
    ├── main.jsx              # StrictMode -> BrowserRouter -> AuthProvider -> App; global CSS imports
    ├── App.jsx               # Route table and ProtectedRoute + Layout wrappers
    ├── context/AuthContext.jsx
    ├── api/                  # client.js (fetch/CSRF), audit.js, bidder.js (+Mock), seller.js (+Mock)
    ├── pages/                # Login, Register, BidderDashboard, SellerDashboard, AuditLogs, RoleHome, Unauthorized
    ├── components/           # Layout, ProtectedRoute, StatusBanners, ModalFrame, ConfirmDialog, PortalBrand, bidder/, seller/
    ├── styles/               # bidder.css, portal-pages.css, seller.css (plus baseline src/index.css)
    └── utils/format.js       # formatDate, formatMoney (en-US)
```

---

## 3. Routing & Role Guards (`src/App.jsx`, `src/components/ProtectedRoute.jsx`)

| Path | Access | Screen |
| :--- | :--- | :--- |
| `/login`, `/register`, `/unauthorized` | Public | `LoginPage`, `RegisterPage` (bidders only), `UnauthorizedPage` |
| `/` | Session check (`HomeRedirect`) | Redirects to role home (`/bidder`, `/seller`, `/admin`) or `/login` |
| `/bidder` | `BIDDER` (`Layout`) | `BidderDashboardPage` |
| `/seller` | `SELLER` (`Layout`) | `SellerDashboardPage` |
| `/admin` | `ADMIN` (`Layout`) | `RoleHomePage` *(placeholder)* |
| `/admin/audit-logs` | `ADMIN` (`Layout`) | `AuditLogsPage` |
| `*` | Catch-all | Redirects to `/` |

- `ProtectedRoute` shows `LoadingState` while session bootstrap runs, sends guests to `/login` (preserving `from`), and sends wrong-role users to `/unauthorized`. `DEFAULTED` users stay authenticated (read-only).
- `LoginPage.homeForFrom` rejects non-relative, protocol-relative (`//`), backslash, auth-page, and cross-role paths before redirecting after login.

---

## 4. Auth, Sessions & API Client (`src/api/client.js`, `src/context/AuthContext.jsx`)

- **Cookie sessions + in-memory CSRF:** Every `apiRequest` sends `credentials: 'include'`. The per-session CSRF token returned in `{ user, csrfToken }` lives only in memory in `client.js` (zero `localStorage`/`sessionStorage` auth state) and is sent as `X-CSRF-Token` on `POST`/`PUT`/`PATCH`/`DELETE` only.
- **Bootstrap & 401 handling:** `AuthProvider` restores `{ user, csrfToken }` via `GET /api/auth/me` on mount. Unexpected `401` responses clear the CSRF token and dispatch `window` `'auth:unauthorized'`, which clears `AuthContext`. Login and `/api/auth/me` pass `skipUnauthorizedEvent: true` so bad credentials or logged-out boots do not emit global logouts.
- **Race-condition safety:** `AuthContext` bumps `sessionVersionRef` on login/register/logout/`auth:unauthorized`/unmount so stale in-flight requests cannot overwrite newer state. `AuditLogsPage` uses the same monotonic-ID pattern (`listRequestIdRef`, `detailRequestIdRef`) for list/detail fetches.
- **Responses & errors:** `204 No Content` returns `undefined` without JSON parsing; non-2xx throws `ApiError(status, message, body)` preserving validation `details[]`. `client.js`'s `getErrorMessage` handles `429` and formats `details[].message`.
- **Account flags & passwords:** `isDefaulted` (`accountStatus === 'DEFAULTED'`) sets `isReadOnly = true`. `isDealerTaxExpired` (UTC date check) is exposed separately for verification-gated actions and `StatusBanners`. Passwords are never trimmed.

---

## 5. Feature Modules & Adapter Contracts

| Module | Live APIs Used | Adapter Contracts & Notes |
| :--- | :--- | :--- |
| **Auth** (`LoginPage`, `RegisterPage`) | `/api/auth/{login,register,me,logout}` | `RegisterPage` sends the `INDIVIDUAL` / `DEALER` discriminated union, maps backend `details[]` onto per-field errors, and redirects directly to `/bidder` (registration creates the session). `logout-all` and password change have no UI. |
| **Bidder** (`src/api/bidder.js`) | `GET /api/sessions`, `GET /api/users/me/participations`, `GET /api/sessions/:id/participation`, `POST /api/sessions/:id/register`, `POST /api/listings/:id/bids` | Bids always target `listingId` (never `itemId`) with `{ bidAmount, confirmSelfOutbid? }` (`SELF_OUTBID_CONFIRMATION_REQUIRED`). Participations are best-effort merged onto paginated sessions (`fetchAllPages`). `wins`, `payments`, `release-passes`, and `deposits` throw `ApiNotImplementedError` unless `VITE_BIDDER_MOCK=true`; secondary tabs lazy-load on first visit in live mode. |
| **Seller** (`src/api/seller.js`) | Full CRUD/workflow in `ENDPOINTS`: `/api/storage-sites`, `/api/government-bodies`, `/api/lots`, `/api/items`, `/api/sessions(/manage)`, `/api/listings/*`, `/api/release-passes/*` | All 4 tabs (Lots, Sessions, Approvals, Release Passes) work live and under `VITE_SELLER_MOCK=true`. `fetchListingReleasePass` treats `404` as `null` (not yet issued); `verifyReleasePassCode` enforces `RP-[0-9A-F]{12}`. |
| **Admin** (`src/api/audit.js`) | `GET /api/audit-logs`, `GET /api/audit-logs/:logId` | Separates draft vs. applied filters (resets to page 1 on apply/reset/limit change), converts `datetime-local` inputs to UTC ISO (`from <= to` guard), and opens a detail drawer. `/admin` home is a stub. |

- **Bidder status mapping:** `LIVE -> OPEN`, `SCHEDULED -> UPCOMING`, `CLOSED`/`CANCELLED`/`SUSPENDED -> CLOSED`. Eligibility (`evaluateBidderEligibility`) always evaluates raw status (fail-closed) and restricts `BULK_AND_SCRAP` sessions to `['DEALER']`.

---

## 6. Shared UI, Styling & Accessibility Rules

- **Stylesheet load order (`src/main.jsx`):** `index.css` -> `bidder.css` -> `portal-pages.css` -> `seller.css`. `bidder.css` defines shared `.btn`, `.data-table`, `.detail-grid`, `.release-pass`, and `.modal-*` classes; `seller.css` must keep its overrides scoped under `.seller-dashboard`.
- **Shared primitives:** `Layout` (flag stripe, header, role nav, `StatusBanners`, logout confirm), `ModalFrame` (focus trap, Escape/backdrop close, `dismissible`, focus restore; re-exported under `components/bidder/`), `ConfirmDialog` (native `<dialog>` with jsdom fallback).
- **Accessibility, RTL & print:** Tablists use RTL-aware roving `tabindex` (`ArrowLeft`/`ArrowRight`/`Home`/`End`); dashboards use logical CSS properties (`inline-start`/`end`), `prefers-reduced-motion`, and single-card `@media print` isolation (`is-printing-single` / `is-print-target`) for release passes.

---

## 7. Testing Conventions (`vitest.config.js`)

- Unit tests are colocated beside source files as `*.test.{js,jsx}` and run via `npm test` (`vitest run`).
- Tests run in `jsdom` and mock `fetch` or API adapters directly—no backend server or PostgreSQL database is required.
- `vitest.config.js` intentionally sets `pool: 'threads'` because `vmThreads` crashes in Windows sandboxes.
- `src/styles/seller.test.js` guards stylesheet scoping boundaries so Seller rules do not leak into Bidder or Admin pages.
