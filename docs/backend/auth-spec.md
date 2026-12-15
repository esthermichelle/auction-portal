# Backend Authentication & Session Specification (`auction-portal/backend`)

Canonical implementation contract for authentication, server-side session management, CSRF protection, and RBAC middleware in `auction-portal/backend`.

---

## 1. Architecture Summary

- **Session model:** Stateful opaque server-side sessions in PostgreSQL (`user_sessions`) using the OWASP **identifier + secret verifier split** (`<id>.<secret>`).
- **Transport:** `HttpOnly` cookie only (never URL query params, request body, `localStorage`, or `sessionStorage`).
- **Password hashing:** `argon2id` (OWASP minimum parameters: `memoryCost = 19456` KiB, `timeCost = 2`, `parallelism = 1`).
- **CSRF defense:** Per-session synchronizer token (`user_sessions.csrf_token`) returned in JSON, stored in frontend JS memory, and verified via `X-CSRF-Token` header on authenticated mutations; explicit `Origin` allowlist + `Content-Type: application/json` on unauthenticated `login` and `register`.
- **RBAC & live status:** Every authenticated request verifies the session and joins `users` (plus `bidder` / `dealer_bidder` when applicable) in a single query, rejecting `SUSPENDED` and `BANNED` accounts immediately. `DEFAULTED` accounts keep a **read-only** session: `requireActiveAccount` blocks every self-service mutation until an Admin restores them to `ACTIVE` (see `../domain-rules.md`).

---

## 2. Database Schema Changes (New Migration)

Add a single-file `.sql` migration (`-- Up Migration` / `-- Down Migration`) with:

1. **Case-insensitive unique emails on `users`:**
   ```sql
   CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email));
   ```
2. **Server-side sessions table (`user_sessions`):**
   ```sql
   CREATE TABLE user_sessions (
     session_id TEXT PRIMARY KEY,
     secret_hash BYTEA NOT NULL,
     csrf_token TEXT NOT NULL,
     user_id BIGINT NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     CONSTRAINT ck_user_sessions_expires_after_created CHECK (expires_at > created_at)
   );

   CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id);
   CREATE INDEX idx_user_sessions_expires_at ON user_sessions (expires_at);
   ```

> **Intentionally omitted:** No `failed_login_attempts` or `locked_until` columns on `users` (avoids Admin and rival-bidder account-lockout DoS during live auctions).

---

## 3. Session Lifecycle, Cookies & Timeouts

### Token Generation & Storage
- **`session_id`:** 16 cryptographically random bytes (`crypto.randomBytes(16).toString('base64url')`). Safe to log for session correlation; never grants access on its own.
- **`secret`:** 24 cryptographically random bytes (192 bits of entropy, `crypto.randomBytes(24).toString('base64url')`). Never persisted in Postgres or logs.
- **`secret_hash`:** 32-byte raw `SHA-256` digest of `secret` stored in `user_sessions.secret_hash` (`BYTEA`).
- **`csrf_token`:** 32 cryptographically random bytes (`crypto.randomBytes(32).toString('base64url')`) stored in `user_sessions.csrf_token`.
- **Cookie value:** `<session_id>.<secret>`.

### Cookie Attributes
| Environment | Cookie Name | `HttpOnly` | `Secure` | `SameSite` | `Path` | `Domain` | Persistence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Production (`NODE_ENV === 'production'`) | `__Host-sid` | `true` | `true` | `Lax` | `/` | *(omitted)* | Non-persistent (session cookie) |
| Development / Test | `sid` | `true` | `false` | `Lax` | `/` | *(omitted)* | Non-persistent (session cookie) |

- Accept session tokens **strictly from cookies** (`req.cookies[cookieName]`). Never accept session IDs from query strings, headers, or request bodies.
- Always generate a brand-new session on login, registration, and password change (session fixation protection).

### Server-Side Timeouts
- **Idle timeout:** Default **30 minutes** (`SESSION_IDLE_TIMEOUT_MINUTES`), evaluated strictly on the server clock against `last_active_at`.
- **Absolute timeout:** Default **8 hours** (`SESSION_ABSOLUTE_TIMEOUT_HOURS`), evaluated strictly on the server clock against `expires_at`.
- **Sliding write throttle:** Update `last_active_at = now()` only when `now() - last_active_at >= 5 minutes` (or half the idle timeout if configured shorter) so routine reads avoid unnecessary `UPDATE`s.
- **On-demand expiry cleanup:** If `authenticate` encounters an expired session row (idle or absolute), delete that row by `session_id`, clear the cookie, and return `401`.

### Response Headers & Logout Cleanup
- All `/api/auth/*` responses set `Cache-Control: no-store`.
- `POST /api/auth/logout` deletes `WHERE session_id = $1`, clears the session cookie (matching `httpOnly`, `secure`, `sameSite`, `path`), and sends `Clear-Site-Data: "cookies", "storage"`.
- `POST /api/auth/logout-all` deletes `WHERE user_id = $1` and performs the same cookie/header cleanup.
- **Mid-session ban/suspend invariant:** Any Admin or `SYSTEM` transition to `SUSPENDED` or `BANNED` must delete all rows in `user_sessions` for that `user_id` inside the same database transaction. Even before cleanup, `authenticate` rejects any user whose `account_status` is not `ACTIVE` or `DEFAULTED`.
- **`DEFAULTED` keeps sessions:** A `SYSTEM` transition to `DEFAULTED` does **not** delete `user_sessions`; the account stays signed in with read-only access (`me`, `logout`, `logout-all`, and later read-only Phase 5 views), while `requireActiveAccount` returns `403` on mutations.

---

## 4. Password Policy, Hashing & Anti-Enumeration

### Hashing (`argon2id`)
- Shared config constant used everywhere:
  - `type: argon2.argon2id`
  - `memoryCost: 19456` (19 MiB)
  - `timeCost: 2`
  - `parallelism: 1`
- **Startup dummy hash:** Compute one dummy `argon2id` hash once at module/app startup using the **exact same shared config** so timing never drifts if cost parameters are upgraded later.
- **No hash leakage:** Repositories must use explicit SQL column lists (`SELECT user_id, email, ...`)—never `SELECT *` on `users`. Never log passwords, cookies, or `csrf_token`.

### Password Rules (Zod + Service Validation)
- **Length:** Minimum **12** characters, maximum **128** characters (prevents long-password hashing DoS; never silently truncate).
- **Characters:** Allow all printable/Unicode characters and whitespace. **Never `.trim()` passwords.** No mandatory uppercase/number/symbol composition rules.
- **Offline blocklist:** Bundle a local top-10k common-password list (loaded into a `Set` once at startup) and reject passwords matching the blocklist (case-insensitive) or equal to / containing the user's normalized email local-part or username (case-insensitive).

### Anti-Enumeration Rules
- **Login (`POST /api/auth/login`):**
  1. Normalize `email = input.email.trim().toLowerCase()`.
  2. Look up user by `LOWER(email)`.
  3. Always verify password first: run `argon2.verify(user.password, password)` if found, or `argon2.verify(dummyHash, password)` if not found.
  4. If user not found OR password does not match -> return **`401`** `{ "error": "Invalid email or password" }`.
  5. **Only after password matches:** check `account_status` is `ACTIVE` or `DEFAULTED` (a `DEFAULTED` login gets a read-only session and `user.accountStatus = 'DEFAULTED'`). If `SUSPENDED` or `BANNED`, do **not** create a session and return **`403`** `{ "error": "Account is not active. Please contact support." }` (never expose internal ban reasons).
- **Registration (`POST /api/auth/register`):**
  - On any unique-key conflict (`email`, `national_id`, `commercial_register_no`, `tax_register_no` -> Postgres `23505`), roll back the transaction and return a generic **`409`** `{ "error": "Unable to complete registration with the provided details" }` without revealing which field collided.

---

## 5. Auth v1 Endpoints Contract

All endpoints live under `/api/auth` (`src/modules/auth/`). Request bodies are validated strictly with Zod (`validateRequest`), attached to `req.validated`, and must reject unknown privilege fields (`.strict()`).

### `POST /api/auth/register`
- **Access:** Public (`BIDDER` self-registration only; `ADMIN` and `SELLER` cannot self-register).
- **Protections:** Login/Register origin & JSON check (`Origin` allowlist + `Content-Type: application/json`), per-IP rate limiter (10 / hour).
- **Body (Zod discriminated union on `bidderType`, `.strict()`):**
  - Common: `email` (trimmed, lowercased, valid email, max 254), `username` (trimmed, 3–50 chars), `password` (12–128 chars, untrimmed), `bidderType` (`'INDIVIDUAL' | 'DEALER'`).
  - When `bidderType === 'INDIVIDUAL'`: `fname` (1–100), `minit` (optional/nullable, max 10), `lname` (1–100), `nationalId` (`/^\d{14}$/`).
  - When `bidderType === 'DEALER'`: `companyName` (1–200), `commercialRegisterNo` (1–50), `taxRegisterNo` (1–50), `taxCardExpiryDate` (`YYYY-MM-DD`, valid calendar date strictly in the future on the server date).
- **Behavior:** Inside `withTransaction`: insert `users` (`user_role = 'BIDDER'`, `account_status = 'ACTIVE'`) -> insert `bidder` (`verification_status = 'PENDING'`) -> insert `individual_bidder` or `dealer_bidder` -> create initial `user_sessions` row.
- **Responses:**
  - `201 Created`: Sets session cookie; returns `{ user, csrfToken }`.
  - `400 Bad Request`: Zod validation failure or blocklisted/weak password.
  - `403 Forbidden`: Untrusted origin / invalid `Content-Type`.
  - `409 Conflict`: Generic registration conflict (rolls back entire transaction).
  - `429 Too Many Requests`: Rate limit exceeded.

### `POST /api/auth/login`
- **Access:** Public (any role: `ADMIN`, `SELLER`, `BIDDER`).
- **Protections:** Login/Register origin & JSON check, per-IP limiter (20 / 15 min) + per-`(IP + normalizedEmail)` failed-attempt limiter (5 / 15 min, `skipSuccessfulRequests: true`).
- **Body (`.strict()`):** `email` (trimmed, lowercased, valid email), `password` (string, 1–128 chars, untrimmed).
- **Behavior:** Timing-safe `argon2id` verify -> check `account_status` is `ACTIVE` or `DEFAULTED` -> insert new `user_sessions` row -> set session cookie. Log a structured security warning on repeated failures (never log passwords).
- **Responses:**
  - `200 OK`: Sets session cookie; returns `{ user, csrfToken }`.
  - `400 Bad Request`: Invalid input format.
  - `401 Unauthorized`: `{ "error": "Invalid email or password" }`.
  - `403 Forbidden`: `{ "error": "Account is not active. Please contact support." }` for `SUSPENDED` / `BANNED` (only after password matches) or untrusted origin.
  - `429 Too Many Requests`: Rate limit exceeded (`Retry-After` header set).

### `POST /api/auth/logout`
- **Access:** Authenticated (`authenticate` + `verifyCsrf`); allowed for `ACTIVE` and `DEFAULTED` accounts.
- **Behavior:** Delete current `session_id` from `user_sessions`, clear session cookie, send `Cache-Control: no-store` and `Clear-Site-Data: "cookies", "storage"`.
- **Responses:** `204 No Content`, `401 Unauthorized`, `403 Forbidden` (invalid/missing CSRF).

### `POST /api/auth/logout-all`
- **Access:** Authenticated (`authenticate` + `verifyCsrf`); allowed for `ACTIVE` and `DEFAULTED` accounts.
- **Behavior:** Delete all `user_sessions` rows for `req.user.userId`, clear session cookie, send `Cache-Control: no-store` and `Clear-Site-Data: "cookies", "storage"`.
- **Responses:** `204 No Content`, `401 Unauthorized`, `403 Forbidden` (invalid/missing CSRF).

### `GET /api/auth/me`
- **Access:** Authenticated (`authenticate`); allowed for `ACTIVE` and `DEFAULTED` accounts (the frontend uses `user.accountStatus` to show the read-only banner).
- **Behavior:** Returns `{ user, csrfToken }` where `user` contains safe fields only (`userId`, `email`, `username`, `userRole`, `accountStatus`, plus `bidderType`, `verificationStatus`, and `taxCardExpiryDate` for Bidders). Used by the frontend on page load to restore user state and in-memory `csrfToken`.
- **Responses:** `200 OK`, `401 Unauthorized`.

### `POST /api/auth/change-password`
- **Access:** Authenticated, `ACTIVE` accounts only (`authenticate` + `requireActiveAccount` + `verifyCsrf` + per-user rate limiter: 5 / 15 min). `DEFAULTED` accounts get `403`.
- **Body (`.strict()`):** `currentPassword` (1–128 chars, untrimmed), `newPassword` (12–128 chars, untrimmed).
- **Behavior:**
  1. Verify `currentPassword` against stored hash -> if wrong, return `401` (`"Current password is incorrect"`).
  2. Reject if `newPassword === currentPassword` (`400`) or `newPassword` fails blocklist/identity checks (`400`).
  3. Hash `newPassword` with `argon2id`.
  4. Inside `withTransaction`: update `users.password`, delete **all** `user_sessions` rows for `req.user.userId`, and insert a **new** rotated session row.
  5. Set the new session cookie and return `200 OK` `{ message: "Password updated", csrfToken }`.
- **Responses:** `200 OK`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden` (CSRF or non-`ACTIVE` account), `429 Too Many Requests`.

### Offline Admin Bootstrap Script (`scripts/create-admin.js`)
- Not an HTTP endpoint; run locally or on the server once to seed the initial `ADMIN`.
- Reads input via CLI/env args (never hardcodes credentials in source), validates password policy, hashes with `argon2id`, and inside `withTransaction` inserts `users` + `admin` + `audit_log` (`actor_type = 'SYSTEM'`, `log_type = 'USER'`, `action_type = 'BOOTSTRAP_ADMIN'`, `admin_id = NULL`) + `user_log` (`previous_account_status = NULL`, `new_account_status = 'ACTIVE'`).
- Admin HTTP endpoints for creating other `ADMIN`/`SELLER` accounts, banning/suspending users, and verifying Bidders belong in `src/modules/users/`. **v1 rule:** Admins can create Admins, but account status changes target `SELLER` and `BIDDER` accounts only (any `ADMIN` target -> `403`).

---

## 6. Security Middleware & Guards

### Auth & RBAC Middlewares (`src/middlewares/`)
1. **`authenticate`:**
   - Reads `req.cookies[cookieName]`, splits strictly on `.` into `[sessionId, secret]` (reject malformed -> `401`).
   - Runs 1 SQL query (`user_sessions JOIN users LEFT JOIN bidder LEFT JOIN dealer_bidder WHERE session_id = $1`).
   - Computes `SHA-256(secret)` and compares to `secret_hash` with `crypto.timingSafeEqual` (checking buffer length first).
   - Verifies server-side `expires_at > now()` and `now() - last_active_at <= idleTimeout` (deletes expired row on demand -> `401`).
   - Verifies `account_status` is `ACTIVE` or `DEFAULTED` (rejects `SUSPENDED` / `BANNED` -> `403` and clears cookie). `DEFAULTED` passes so read-only routes keep working.
   - Throttled update of `last_active_at` when older than the write-throttle interval.
   - Attaches `req.user` and `req.session = { sessionId, csrfToken }`.
2. **`requireRole(...allowedRoles)`:** Fail-closed guard checking `allowedRoles.includes(req.user.userRole)` -> `403 Forbidden`.
3. **`requireActiveAccount`:** Runs after `authenticate` on every self-service mutation (e.g., `change-password`, verification resubmission, session registration, bidding, installment payments). Requires `req.user.accountStatus === 'ACTIVE'` -> `403 Forbidden` (`"Account is not active. Please contact support."`) for `DEFAULTED`; missing `req.user` -> `401`. Read-only routes (`me`) and session cleanup (`logout`, `logout-all`) do not use it.
4. **`requireVerifiedBidder`:** Requires `req.user.userRole === 'BIDDER'`, `req.user.verificationStatus === 'VERIFIED'`, and—for `DEALER` bidders—that `taxCardExpiryDate` is not expired on the server UTC date -> `403 Forbidden`. Unverified (`PENDING` / `REJECTED` / `EXPIRED`) `ACTIVE` Bidders still hold normal login sessions (`user_sessions`) so they can check status and resubmit verification documents; `requireVerifiedBidder` gates auction session registration and bidding only (installment payments use `requireRole('BIDDER')` + `requireActiveAccount`, not `requireVerifiedBidder`; see `../domain-rules.md`).
5. **`verifyCsrf` (authenticated mutations):**
   - Applies to `POST`, `PUT`, `PATCH`, `DELETE`.
   - Reads `X-CSRF-Token` header and compares against `req.session.csrfToken` using `crypto.timingSafeEqual` -> `403 Forbidden` on missing/mismatch.
6. **`verifyOriginAndContentType` (unauthenticated state-changing endpoints: `login`, `register`):**
   - Requires `Content-Type` to be `application/json` (rejects `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain` -> `415`).
   - Checks `Origin` (when present): rejects `Origin: null`, blank `Origin`, and any origin not in `CORS_ORIGINS` (`403`).

### App-Wide Hardening (`src/app.js` & `src/config/env.js`)
- `helmet()` with `X-Content-Type-Options: nosniff` and strict API-only `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
- Credentialed `cors` using explicit `CORS_ORIGINS` allowlist from `env.js` (never `*`, never regex subdomain wildcards).
- `cookie-parser()` and `express.json({ limit: '16kb' })`.
- Configurable `app.set('trust proxy', env.trustProxy)` for reverse-proxy deployments.
- **No backend HTML-escaping middleware** (anti-pattern per OWASP XSS cheatsheet); apply `https://`-only Zod validation on URL fields instead.
- Single configurable rate-limiter factory (`createRateLimiters`, configured via `createApp({ rateLimitOverrides })`) so integration tests can verify `429` behavior with flat overrides without interfering with other tests.

### Environment Variables to Add (`src/config/env.js`)
- `CORS_ORIGINS`: comma-separated list of valid `http(s)://` origins (required in prod; sensible local default in dev/test).
- `SESSION_IDLE_TIMEOUT_MINUTES`: positive integer (default `30`).
- `SESSION_ABSOLUTE_TIMEOUT_HOURS`: positive integer (default `8`).
- `TRUST_PROXY`: boolean or non-negative hop count (default `false`).

---

## 7. Required Verification & Selective TDD Coverage

Write failing tests first (Red -> Green) against the real `_test` Postgres database for:
1. **Migration:** `up -> down -> up` verifying `user_sessions` constraints/cascades and `uq_users_email_lower` case-insensitive uniqueness.
2. **Registration:** Happy paths for `INDIVIDUAL` and `DEALER`; `400` mass-assignment rejection (`userRole: 'ADMIN'`, `verificationStatus: 'VERIFIED'`); `400` password policy (`<12`, `>128`, common blocklist, contains email/username, whitespace preserved); `400` expired `taxCardExpiryDate`; generic `409` on duplicate email/national ID/commercial register/tax register with verified atomic rollback (zero orphan `users` or `bidder` rows).
3. **Login & Anti-Enumeration:** Case-insensitive email login; `401` identical error for unknown email vs. wrong password (and unit test verifying dummy `argon2.verify` runs on unknown email); `403` neutral error for `SUSPENDED`/`BANNED` *only after* valid password (wrong password on banned account still returns `401`); `DEFAULTED` login succeeds with a read-only session; cookie attributes (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` + `__Host-sid` in production mode).
4. **Sessions & Middleware:** Valid cookie populates `req.user` without `password`; tampered `secret` or malformed cookie -> `401`; idle timeout expiry & absolute timeout expiry delete session row and return `401`; mid-session `SUSPENDED`/`BANNED` update immediately rejects existing cookie with `403`; mid-session `DEFAULTED` keeps the cookie valid for read-only routes; `requireActiveAccount` (`DEFAULTED`), `requireRole`, and `requireVerifiedBidder` (including expired `DEALER` tax card) return `403`.
5. **CSRF & Origin Guards:** Authenticated mutations without `X-CSRF-Token` or with wrong token -> `403`; unauthenticated `login`/`register` with `application/x-www-form-urlencoded`, `Origin: null`, or untrusted `Origin` -> blocked.
6. **Logout & Change Password:** `logout` invalidates only current session (other device stays logged in) + sets `Cache-Control: no-store` and `Clear-Site-Data`; `logout-all` invalidates all devices; `change-password` rejects wrong `currentPassword` (`401`), rotates current session, invalidates old sessions, and allows login only with new password; `DEFAULTED` accounts can call `me`, `logout`, and `logout-all`, but `change-password` returns `403` without touching the password or sessions.
7. **Rate Limiting:** Configured low-threshold test verifying Per-IP and Per `(IP + email)` `429` responses with `Retry-After` and confirming a second user on the same IP isn't locked out by another user's `(IP + email)` failures.

---

## 8. Deferred to v2
- Email verification & forgot-password reset flow (requires transactional email provider).
- Multi-Factor Authentication (MFA — recommended first for `ADMIN` and `SELLER`).
- Progressive per-account delay (if distributed attacks become an observed threat).
- Redis store for `user_sessions` and `express-rate-limit` when scaling horizontally beyond one Node instance.
