# Egyptian Government Asset Auction Portal

PERN stack: PostgreSQL, Express, React (Vite), JWT.

## Layout
```
backend/
  migrations/        001_init.sql (schema), 002_seed.sql (reference data)
  scripts/migrate.js applies migrations once each
  src/
    config/ db/ middleware/        shared pieces
    modules/<feature>/             auth users items sessions bids payments settlement
      *.routes.js  *.controller.js  *.service.js  *.repository.js
frontend/            React + Vite
docs/                ERD (.drawio) and BUSINESS_RULES.md
scripts/             create_issues.sh (GitHub issues, safe to re-run)
```

## Conventions
- **Controller** = `req`/`res` only. **Service** = business rules and transactions. **Repository** = SQL only.
- Repository functions take an optional `client` as the last argument; services use `withTransaction()` to run several in one transaction.
- Many rules (deposit, bid increment, state transitions) are also enforced by DB triggers. Read `docs/BUSINESS_RULES.md` before changing them.

## Run locally
```bash
createdb auction_portal
cd backend && cp .env.example .env     # edit DATABASE_URL and JWT_SECRET
npm install
npm run migrate                        # 001 + 002
npm run dev                            # http://localhost:4000/test
```
Frontend: put the Vite app in `frontend/` (`npm create vite@latest frontend -- --template react`).

## Workflow
1. Never push to `main`. Branch: `feature/<module>-<short-name>`.
2. Open a Pull Request; at least one teammate reviews before merge.
3. Change the schema by editing `001_init.sql` only until the first release; after that add `003_*.sql` migrations.

## Seed Initial Users
After applying the database migrations, configure these variables in `backend/.env`:

- `SEED_ADMIN_PASSWORD`
- `SEED_SELLER_PASSWORD`
- `SEED_BIDDER_PASSWORD`

Use development-only passwords. Never commit real credentials.

From the repository root, run:

```bash
node backend/scripts/seed.js
```

The script creates one admin, one seller, two individual bidders, and one dealer bidder. Running it multiple times does not duplicate users.
