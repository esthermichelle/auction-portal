# Backend Architecture (`auction-portal/backend`)

Conventions for the **Express 5** + PostgreSQL + ESM backend using a **feature-based CSR (Controller – Service – Repository)** pattern.

---

## 1. Directory Layout

```text
backend/
├── AGENTS.md
├── package.json              # "type": "module"
├── eslint.config.js          # ESLint 9 flat config + eslint-plugin-promise
├── migrations/               # node-pg-migrate single-file raw .sql migrations
└── src/
    ├── server.js             # Entry point, DB pool startup, graceful & fail-fast shutdown
    ├── app.js                # Express 5 app, security/CORS/cookie middlewares, routes, error handler
    ├── config/               # Zod-validated env config & constants
    ├── db/                   # pg Pool instance & withTransaction helper
    ├── errors/               # AppError class & Postgres/Zod error translators
    ├── middlewares/          # auth, RBAC guards, validateRequest(zodSchema), CSRF, rate limits, errorHandler
    └── modules/
        └── <feature>/        # e.g., auth, users, lots, sessions, listings, bids, payments, audit
            ├── <feature>.routes.js
            ├── <feature>.controller.js
            ├── <feature>.service.js
            ├── <feature>.repository.js
            └── <feature>.schema.js
```

---

## 2. CSR Layer Responsibilities & Express 5 Rules

Keep dependencies strictly one-way: **Routes -> Controller -> Service -> Repository**.

- **Express 5 specifics:**
  - Rejected promises from `async` route handlers forward automatically to `errorHandler` (no `asyncHandler` wrapper required).
  - `req.query` is **read-only** in Express 5—never assign back to `req.query`.
  - Route wildcards must be named (e.g., `/*splat`, not bare `*`).
- **Routes (`*.routes.js`) & Schemas (`*.schema.js`):**
  - Wire auth, RBAC (`ADMIN` / `SELLER` / `BIDDER`), rate-limiting, and `validateRequest(schema)` middlewares.
  - `validateRequest` parses `{ params, query, body }` with `zod` and attaches the parsed result to **`req.validated`** (never mutating `req.query`).
- **Controller (`*.controller.js`):**
  - Thin HTTP adapter: read validated input strictly from **`req.validated`** (plus `req.user`), call one service method, and send the HTTP response (`res.status(...).json(...)`).
  - No SQL, no business rules, and no `try/catch` boilerplate.
- **Service (`*.service.js`):**
  - Owns business rules, state-machine checks, **per-Seller ownership checks** (`LOT` inventory is shared while `AVAILABLE`; starting at `AUCTION_SESSION`, a Seller can only modify, submit, manage listings, approve/reject winners, or issue release passes for their own sessions), and transaction boundaries.
  - Opens transactions with `withTransaction(async (client) => { ... })` and passes `client` to every repository call—including `AUDIT_LOG` + child (`USER_LOG` / `SESSION_LOG`) inserts—so all writes commit or roll back atomically.
  - Never touches `req` or `res`.
- **Repository (`*.repository.js`):**
  - Holds SQL queries only; no business rules or `BEGIN`/`COMMIT`.
  - Every function accepts a `client` parameter (defaulting to `pool` for standalone reads) so services can compose multiple repository calls in one transaction.
  - Uses parameterized queries (`$1, $2, ...`) only and maps `snake_case` Postgres columns to `camelCase` JS objects.

---

## 3. Transactions & Lock Ordering (`src/db/`)

### `withTransaction` Contract
- Acquire a client from `pool.connect()`.
- Run `BEGIN`, execute the callback with `client`, then `COMMIT`.
- On any error, run `ROLLBACK` and rethrow.
- Always call `client.release()` inside a `finally` block so connections never leak.
- Background jobs (scheduler running `SYSTEM` actions such as session open/close and default/ban) must use the same service/transaction contract and audit logging.

### Consistent Row Lock Ordering (Deadlock Prevention)
When a transaction acquires `SELECT ... FOR UPDATE` locks across multiple tables, lock them in this fixed order:

1. `AUCTION_SESSION`
2. `AUCTION_LISTING`
3. `LOT`
4. `PARTICIPATES_IN`
5. `PAYMENT`
6. `USER`

**Scope rules:**
- **Applies only to rows you actually need to lock.** Do *not* `FOR UPDATE` earlier tables unnecessarily—for example, when placing a bid, verify `AUCTION_SESSION.session_status = 'LIVE'` with a **plain read** and lock **only** the target `AUCTION_LISTING` row (`SELECT ... FOR UPDATE`) so bidding on different lots in the same session does not serialize behind a session-wide lock.
- **Pure `INSERT`s do not need `FOR UPDATE` locks on themselves** (e.g., inserting `BID`, `RELEASE_PASS`, or `AUDIT_LOG` rows relies on locking the relevant parent row plus database unique/foreign-key constraints).

---

## 4. Auth, Session Security & Real-Time Transport

*(Full endpoint, schema, timeout, and anti-enumeration contract lives in [auth-spec.md](./auth-spec.md).)*

- **Password hashing:** Hash and verify passwords with `argon2id` (`m=19456`, `t=2`, `p=1`), with a startup-computed dummy hash using the same config for constant-time login anti-enumeration.
- **Opaque server-side sessions in `httpOnly` cookie:** Store sessions in Postgres (`user_sessions`) using the OWASP **`id.secret` split**—cookie carries `<id>.<secret>`, DB stores `session_id` (PK) + `SHA-256(secret)` (`BYTEA`) verified via `crypto.timingSafeEqual` (raw `secret` is never stored). Set `httpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`, and `Secure` + `__Host-` prefix in production. Enforce both server-side **idle** and **absolute** timeouts.
- **Per-request live DB check & instant revocation:** Auth middleware runs a single `user_sessions JOIN users` query on every authenticated request for live `user_role` and `account_status` (plus Bidder `verification_status` / `tax_card_expiry_date` when needed), rejecting `SUSPENDED` and `BANNED` accounts immediately. Bans, suspensions, and password changes also delete `user_sessions` rows for that user in the same transaction.
- **RBAC & Ownership:** Enforce role and verified-bidder guards in route middleware (`requireRole`, `requireVerifiedBidder`); enforce per-Seller resource ownership in services.
- **Cross-origin, CSRF & abuse protection:**
  - Credentialed CORS with an explicit origin allowlist (never `*` with credentials, never `Origin: null`).
  - Per-session synchronizer CSRF token (`user_sessions.csrf_token`, returned in JSON and sent via `X-CSRF-Token` header) on authenticated state-changing routes; explicit `Origin` allowlist + `Content-Type: application/json` on unauthenticated `login` and `register`.
  - Security headers (`helmet` with `nosniff` and API-only CSP), `Cache-Control: no-store` on `/api/auth/*`, `Clear-Site-Data` on logout, and layered `express-rate-limit` on login, registration, password change, and live bidding endpoints.
- **Live bidding transport (WebSockets / Socket.IO — `TBD`):** Because browsers send cookies on WebSocket handshakes without CORS preflights (Cross-Site WebSocket Hijacking), the handshake must authenticate via the session cookie against `user_sessions`, validate the `Origin` header against the explicit allowlist, and re-check `account_status`/`role` in the DB on connect.

---

## 5. Error Handling Design

1. **Operational vs. Programming errors (`isOperational`):**
   - Expected failures (validation error, 404, unauthorized/forbidden, invalid state transition, ownership mismatch, duplicate key) throw `AppError` with `isOperational = true` and an explicit HTTP status code.
   - Unexpected bugs (`TypeError`, DB outage) are programming errors: log full details server-side (via structured logger), return a generic `500` message in production, and never leak stack traces.
2. **Boundary translation:**
   - Translate `pg` error codes (e.g., `23505` unique violation -> `409`, `23503` foreign key violation -> `400`/`404`, `23514` check constraint -> `400`, `40P01` deadlock detected) and `zod` errors (`400`) in one place inside `errorHandler`.
3. **Fail-fast process lifecycle:**
   - Handle `unhandledRejection` and `uncaughtException` by logging and exiting cleanly so the process manager restarts the service in a clean state.
