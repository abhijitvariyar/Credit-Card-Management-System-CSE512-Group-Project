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

You need the API running on port 3000. Without a database, use the in-memory API:

```bash
# terminal 1 — API with sample data (resets on restart)
cd server && npm run dev:memory

# terminal 2 — portal on http://localhost:5173
cd client/portal && npm install && npm run dev
```

Sample logins in memory mode: `admin` / `admin-password` and `ada` / `password123`.
Against the real server (`npm run dev` in `server/`), create an admin with `npm run create-admin -- <name>`.

The dev server proxies `/api/*` to `http://localhost:3000` (override with `API_URL=...`), so no CORS setup is needed.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm test` | Component and API-client tests (jsdom, fetch mocked) |
| `npm run build` | Type-check and production build to `dist/` |

## Layout

```
src/
  api/          client.ts (fetch wrapper, ApiError), session.ts (sign-in state), types.ts
  components/   Layout, RequireAuth, CustomerForm, AccountsTable, ui (Field, Dialog, badges…)
  pages/        LoginPage; admin/ (customers list, new, detail + account dialogs); user/ (my accounts)
  lib/          hooks (useAsync, useSession, useDebounced), formatting, US states
test/           vitest + Testing Library
```

Notes:
- The session (JWT) is kept in `sessionStorage`: it survives a reload and ends when the tab closes. A 401 from the API signs you out.
- Money is shown formatted but never calculated in the browser; the server is the source of truth.
- Light and dark themes follow the OS setting; the layout works down to phone width.
