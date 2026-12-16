# Frontend

Vite + React app for the Egyptian Government Asset Auction Portal.
Routing via React Router; authentication state lives in
`src/context/AuthContext.jsx` and the JWT is attached by `src/api/client.js`.

## Run

```bash
cp .env.example .env   # optional; see below
npm install
npm run dev            # http://localhost:5173
npm run build          # production build into dist/
```

## API base URL

`src/api/client.js` reads `VITE_API_URL`:

- **Unset/empty (default in dev):** requests go to relative `/api/...` and
  Vite proxies them to `http://localhost:4000` (see `vite.config.js`), so
  no CORS setup is needed locally.
- **Set:** requests go to that origin directly, e.g.
  `VITE_API_URL=http://localhost:4000` in `.env`.

## Pages in this issue (#70)

- `/login`, `/register` — call `POST /api/auth/login` and
  `POST /api/auth/register` (backend auth module #53 is not merged yet; the
  client codes against the documented JWT contract and tolerates common
  response envelopes).
- `/bidder`, `/seller`, `/admin` — simple role home pages behind
  `ProtectedRoute`; unauthenticated users go to `/login`, wrong-role users
  to their own home.
- Shared components: `ErrorMessage`, `LoadingState`, `ConfirmDialog`
  (used for the logout confirmation).
