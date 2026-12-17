# Admin dashboard — Issue #73

The dashboard uses the existing cookie-session API client and admin route guard. No new npm dependencies or database migrations are required.

## Routes

- /admin — staff overview
- /admin/sessions — sessions directory
- /admin/sessions/:sessionId — session details, bids, release passes and refunds
- /admin/users — user directory, verification decisions and staff creation
- /admin/reference-data — storage sites and government bodies
- /admin/audit-logs — existing audit page

The existing guarded /admin route in App.jsx must use path="/admin/*". Keep the separate /admin/audit-logs route unchanged.

## Verify locally

Run from frontend:

```powershell
node scripts/check-admin-contracts.mjs
npm test
npm run build
```

The schema check loads the installed backend validators, without querying the database. It verifies example write payloads and writes the static frontend user-field mapping only if the checks succeed. If it reports a mismatch, review the named validator before attempting mutations.

The new component and API tests use mocked requests. They do not prove the complete browser-to-database workflow.

## Browser checklist (development database only)

- Log in as an admin and verify that the sidebar and direct routes work. A bidder or seller must not be able to open the admin routes.
- Review a seller's pending session, approve or return it, and inspect a session listing. Use development records for live session controls and cancellations.
- Inspect anonymous bid history, then open a paid listing's release pass and verify its code. A code for another listing must not be accepted as a match.
- Filter the deposit register. Confirm a refund for an eligible paid deposit and verify its updated status and audit entry. Do not refund a held or forfeited deposit.
- Open the user directory, find a pending verification, review the profile, and test valid approval/rejection actions. Review account status changes on test accounts, never the logged-in admin.
- Create and edit a temporary storage site and government body, clear optional contact information, and delete unused records. A referenced record must return a conflict without deletion.
- Create test staff accounts using unique development-only credentials. Never commit passwords.
- Verify the layout on desktop and narrow screens.

The existing session management endpoint accepts pagination but no status filter. The sessions table labels its filter as "Status on this page". The overview counts pending sessions by reading up to 20 pages; the count is unavailable above that limit. Bid history is updated through manual refresh. The full frontend visual identity remains unchanged.

Check Git status before committing. Existing shared modules, backend files, migrations, and the local main branch should remain unchanged by these frontend edits.
