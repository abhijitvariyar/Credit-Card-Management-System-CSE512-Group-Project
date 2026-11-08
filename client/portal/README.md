# Portal — card operations web app

React + Vite + TypeScript front end for the whole system: one app, three roles. Talks to the Express API in `server/`.

| Role | Lands on | Can access |
|---|---|---|
| `user` (customer) | `/me` | Own profile and accounts (later: cards, transactions) |
| `admin` (bank staff) | `/admin/customers` | Customer, account (and later card) management |
| `master` (operations) | `/dashboard` | **Only** the cluster dashboard (M6, not built yet) |

**Status (M3, v1):**
- **Admin:** sign in; search customers; create a customer (optionally with an online login); edit a profile (changing State to another region moves the customer's data fragment); delete a customer; open, edit (credit limit, block codes) and close accounts.
- **User:** sign in; read-only view of their profile and accounts.

Cards (M4) and transactions (M5) come next.

## Run it

The API must be running on port 3000 (see `server/README.md`: `npm run db:start`, `npm run db:seed`, `npm run dev`). Then:

```bash
cd client/portal && npm install && npm run dev   # http://localhost:5173
```

Sample logins: `admin` / `admin-password` and `ada` / `password123`.
The dev server forwards `/api/*` to `http://localhost:3000` (override with `API_URL=...`), so no CORS setup is needed.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Type-check and production build to `dist/` |

## Files

```
src/
  api.ts        data shapes, the logged-in session, one function per API endpoint
  lib.ts        formatting helpers and hooks (useSession, useAsync, useDebounced)
  usStates.ts   the State dropdown
  components/   Layout, RequireAuth, CustomerForm, AccountsTable, ui (Field, Dialog, badges…)
  pages/        LoginPage; admin/ (customer list, new, detail + account dialogs); user/ (my accounts)
```

Notes:
- The session is kept in `sessionStorage`: it survives a reload and ends when the tab closes. Sign out also logs the token out on the server, and any 401 from the API returns you to the login page.
- Money is formatted for display but never calculated in the browser; the server does the math.
- Light and dark themes follow the OS setting, and the layout works down to phone width.
