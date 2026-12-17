# Frontend

Vite + React app for the Egyptian Government Asset Auction Portal.
Routing via React Router; authentication state lives in
`src/context/AuthContext.jsx` and HTTP calls go through
`src/api/client.js`.

## Requirements

- Node.js 20+ (the version used by the Vite 7 toolchain) and npm.
- A running backend (`backend/`) with PostgreSQL for full end-to-end use.
  Frontend unit tests (`npm test`) mock `fetch` and need no database.

## Run

```bash
cp .env.example .env   # optional; see below
npm install
npm run dev            # http://localhost:5173
npm run build          # production build into dist/
npm test               # Vitest unit tests (jsdom, mocked fetch)
```

Start the backend first (from the repository root):

```bash
cd backend
cp .env.example .env   # edit DATABASE_URL; PORT=4000 in the committed example
npm install
npm run migrate:up     # node-pg-migrate up --envPath .env
npm run dev            # http://localhost:4000/health
```

Note the committed `backend/.env.example` sets `PORT=4000`, while
`backend/src/config/env.js` defaults `PORT` to `8000` when it is unset.
Point the frontend proxy (below) at whichever port your backend uses.

## API base URL and Vite proxy

`src/api/client.js` reads the optional `VITE_API_URL`:

- **Unset/empty (default in dev):** requests use relative `/api/...` paths
  and the Vite dev/preview server proxies them to the backend (see
  `vite.config.js`), so the browser only talks to the Vite origin, cookies
  stay same-origin, and no CORS setup is needed locally.
- **Set:** requests go to that origin directly, e.g.
  `VITE_API_URL=http://localhost:4000` in `.env` (the backend must then
  list the frontend origin in `CORS_ORIGINS`).

The proxy target is configurable without code changes:

```bash
# .env (frontend/)
VITE_API_PROXY_TARGET=http://localhost:4000
```

`vite.config.js` falls back to `http://localhost:4000` when the variable is
empty/unset. Restart `npm run dev` after changing it.

## Authentication architecture

The backend does **not** use JWTs. It uses opaque server-side sessions:

- Login/registration set an **HttpOnly session cookie** (`user_sessions`
  rows in PostgreSQL). JavaScript never reads that cookie and nothing
  authentication-related is stored in `localStorage`.
- Auth responses return `{ user, csrfToken }`. The CSRF synchronizer token
  is kept **only in memory** by `src/api/client.js` and sent as the
  `X-CSRF-Token` header on unsafe methods (POST/PUT/PATCH/DELETE) — never
  on GETs, and never persisted.
- On startup `AuthContext` calls `GET /api/auth/me`; the browser sends the
  cookie automatically (`credentials: 'include'` on every request) and the
  response restores `{ user, csrfToken }`.
- A `401` from any request clears the in-memory token and dispatches an
  `auth:unauthorized` event that `AuthContext` listens to.
- Logout is a real backend call: `POST /api/auth/logout` (with CSRF). The
  server deletes the session and clears the cookie (`204 No Content`, which
  the client handles without parsing JSON). `POST /api/auth/logout-all`
  exists on the backend but is not exposed as a normal UI action.
- Backend errors are `{ error, details? }`; the client throws an `ApiError`
  preserving `status` (and validation `details`).

User objects use the backend field names: `userId` (string), `email`,
`username`, `userRole` (`ADMIN` | `SELLER` | `BIDDER`), `accountStatus`
(`ACTIVE` | `DEFAULTED` | `SUSPENDED` | `BANNED`), and for bidders
`bidderType`, `verificationStatus`, and dealer `taxCardExpiryDate`.

Account-status behaviour:

- `ACTIVE` — normal access.
- `DEFAULTED` — authenticated but read-only (the UI shows a warning
  banner; the backend still enforces restrictions).
- `SUSPENDED` / `BANNED` — cannot log in (backend returns `403`).
- Dealers whose `taxCardExpiryDate` is in the past also see an expiry
  warning banner.

Login error handling: `400` validation, `401` invalid credentials,
`403` inactive account, `429` rate-limited (wait before retrying).

## Registration (public self-registration is bidders only)

There is no public ADMIN/SELLER registration. `POST /api/auth/register`
accepts a strict discriminated union on `bidderType`:

Individual (`INDIVIDUAL`):

```json
{
  "email": "bidder@example.com",
  "username": "individual_bidder",
  "password": "Strong Unique Passphrase 2026!",
  "bidderType": "INDIVIDUAL",
  "fname": "Ahmed",
  "minit": "A",
  "lname": "Hassan",
  "nationalId": "28501011234567"
}
```

(`minit` may be `null`/omitted; `nationalId` is exactly 14 digits, with no
restriction on the first digit. Passwords are never trimmed.)

Dealer (`DEALER`):

```json
{
  "email": "dealer@example.com",
  "username": "dealer_account",
  "password": "Strong Unique Passphrase 2026!",
  "bidderType": "DEALER",
  "companyName": "Example Trading Company",
  "commercialRegisterNo": "123456",
  "taxRegisterNo": "987654",
  "taxCardExpiryDate": "2027-12-31"
}
```

(`taxCardExpiryDate` must be a valid future `YYYY-MM-DD` date.)
Successful registration returns `{ user, csrfToken }` and sets the session
cookie, so the frontend navigates straight to the bidder home instead of
requiring a second login. `400`/`409`/`429` responses are shown to the user.

## Role-based routing

| Path | Access |
| --- | --- |
| `/login`, `/register`, `/unauthorized` | public |
| `/` | redirects to the signed-in user's role home (or `/login`) |
| `/bidder` | `BIDDER` |
| `/seller` | `SELLER` |
| `/admin` | `ADMIN` |
| `/admin/audit-logs` | `ADMIN` |

`ProtectedRoute` shows a loading state while the session is being restored,
redirects unauthenticated visitors to `/login`, and sends wrong-role users
to `/unauthorized`. The shared `Layout` shows role-based navigation (admins
also get **Audit Logs**), the signed-in email/role, status banners, and an
accessible logout confirmation (native `<dialog>` with focus management).

The bidder home is the full **Bidder Dashboard** and the seller home is the
**Seller Dashboard**. The admin home remains a placeholder.

## Bidder dashboard (`/bidder`)

`src/pages/BidderDashboardPage.jsx` implements Issue #71 behind the
`BIDDER` route guard. Features:

- **Dashboard hero** — account eligibility, deposits held, payments due,
  and release-pass KPIs, plus an eligibility checklist
  (`evaluateBidderEligibility` in `src/api/bidder.js`) covering auth,
  `BIDDER` role, `ACTIVE` account, `verificationStatus === 'VERIFIED'`,
  dealer tax-card validity, allowed bidder types, and session status.
- **Browse Auctions** — searchable/filterable session cards (title,
  authority, location, status, closing date, required refundable deposit,
  registration state) with lot cards (lot number, title, category,
  condition, starting price, minimum increment, current highest bid, bid
  count, leading indicator) and a registration dialog.
- **Bid dialog** — current highest bid, starting price, increment,
  computed minimum valid next bid, quick increment buttons, and
  client-side validation that rejects bids below the minimum.
- **My Wins & Payments** — won lots, deposit applied, remaining balance,
  seller approval state, payment status/deadline, and checkout that is
  only enabled for approved wins.
- **Release Passes** — printable pass cards (pass number, verification
  code, item/session, issuing authority, pickup location, issue/expiry
  dates, status). Mock passes carry a DEMO watermark.
- **Deposits** — deposit table (ID, session, reference, amount, status,
  last updated) with held/applied/refunded/forfeited summaries. Backend
  statuses `HELD`/`ELIGIBLE`/`REFUNDED`/`FORFEITED` are shown with
  `ELIGIBLE` labelled "Applied".

Session statuses from the backend are mapped for display:
`SCHEDULED → UPCOMING`, `LIVE → OPEN`, `CLOSED/CANCELLED/SUSPENDED →
CLOSED`. Bids reference `listingId` (never an item ID).

### Live backend routes used

| Endpoint | Status |
| --- | --- |
| `GET /api/sessions` | live (sessions + listings). Only the first page is returned; the frontend does not yet traverse backend pagination. |
| `POST /api/sessions/:sessionId/register` | live (registration + deposit) |
| `POST /api/listings/:listingId/bids` | live (body: `{ bidAmount, confirmSelfOutbid? }`) |
| `GET /api/sessions/:sessionId/participation`, `GET /api/users/me/participations` | live (the bidder's own participation records are merged into the session list; `GET /api/users/me/participations` is paginated) |
| `GET /api/bidder/wins` | **not implemented** |
| `POST /api/payments` | **not implemented** |
| `GET /api/release-passes` | **not implemented** |
| `GET /api/deposits` | **not implemented** |

When mock mode is off, the unimplemented endpoints throw
`ApiNotImplementedError` with a clear message — the UI never fabricates a
successful live payment, bid, release pass, or deposit. Pending wins,
payments, release passes, and deposits have no live endpoints yet; do not
treat them as available.

### Mock (demo) mode

Mock mode is **development-only** and requires an explicit opt-in
(set in `frontend/.env.local`; copying `.env.example` does not enable it):

```bash
# frontend/.env.local
VITE_BIDDER_MOCK=true
# Optional: evaluate eligibility as VERIFIED for the demo only
VITE_BIDDER_MOCK_VERIFICATION=VERIFIED
```

- Gated by `import.meta.env.DEV && VITE_BIDDER_MOCK === 'true'`; in a
  production build `isMockMode()` folds to `false` and the mock module is
  not bundled at all.
- Uses in-memory sample data (`src/api/bidderMock.js`) that resets on
  page refresh; a persistent banner labels every simulated action, and
  mock release passes show a DEMO watermark.
- The verification override only affects the local eligibility
  evaluation — it never mutates `AuthContext`/the real user and is never
  sent to the backend.

To switch to live APIs: unset `VITE_BIDDER_MOCK` (or set it to
`false`) and restart `npm run dev`. Browsing, registration, and bidding
go through the verified routes above immediately; wins, payments,
release passes, and deposits fail with `ApiNotImplementedError` until
the backend modules are merged — no frontend change is required beyond
removing the not-implemented handling if desired.

## Seller dashboard (`/seller`)

The seller route is guarded for `SELLER` accounts. It provides inventory lot
management, draft session and listing management, closed-session winner
approval decisions, and paid-lot release pass issuance and verification. The
live adapter uses the backend storage-site, government-body, lot, managed
session, listing, and release-pass routes documented by those API modules.

For local demonstrations only, set `VITE_SELLER_MOCK=true` in
`frontend/.env.local`. The mock runs only in Vite development, uses in-memory
Egyptian auction fixtures, and resets on refresh. The persistent demo banner
identifies simulated records. Unset the flag to use the live API adapter.

## Audit logs (admin)

`GET /api/audit-logs` (admin only) lists audit records and
`GET /api/audit-logs/:logId` returns `{ auditLog }`. Supported query
parameters: `page` (default 1), `limit` (default 20, max 100), `logType`
(`USER`|`SESSION`), `actorType` (`ADMIN`|`SYSTEM`), `actionType`,
`adminId`, `targetUserId`, `sessionId`, `from`, `to` (ISO timestamps).
List responses are `{ data, pagination }` where `pagination` contains
`page`, `limit`, `totalItems`, `totalPages`, `hasNextPage`, `hasPrevPage`.
The page in `src/pages/AuditLogsPage.jsx` sends filters to the server,
resets to page 1 on filter change, and shows record details (actor, target
user or session, previous/new statuses) in a drawer.

## Tests

```bash
npm test   # vitest run --environment jsdom (see vitest.config.js)
```

Coverage includes the API client (credentials, CSRF rules, 401/204/error
handling), `AuthContext` session bootstrap and logout, registration payload
contracts, route guards, and the audit-logs list/detail contracts, plus the
bidder eligibility/API adapter (`src/api/bidder.test.js`), modal focus
trapping (`src/components/bidder/ModalFrame.test.jsx`), component regressions,
and dashboard workflows (`src/pages/BidderDashboardPage.test.jsx`) —
184 tests in total.
Tests mock `fetch`; they do not need PostgreSQL or a running backend.

## Login / Register design implementation

The Login and Register pages share the split-screen design system in
`src/styles/portal-pages.css`: flag stripe, portal brand, register slip,
navy brand panel and warm-paper form side. Login and Register each have
their own focus-visible indicator and keyboard-supporting tabs; the
Register page normalizes email while typing, preserves passwords
verbatim, sanitizes the National ID to 14 digits (native `maxLength` is
removed so pasted values are sanitized first), and shows a UTC note on
the dealer tax-card expiry date.

## Current limitations

- Wins, payments, release passes, and deposits have no backend endpoints
  yet; in mock mode they are clearly labelled simulations, and with mock
  mode disabled they fail with `ApiNotImplementedError` instead of
  pretending to succeed.
- `POST /api/auth/logout-all` and password change are backend-supported
  but have no dedicated UI in this issue.
- Frontend-only disabling (e.g. read-only banners) is a UX aid; the
  backend remains responsible for rejecting unauthorized mutations.
