# Portal — card operations web app

React + Vite + TypeScript front end for the whole system: one app, three roles. Talks to the Express API in `server/`.

| Role | Lands on | Can access |
|---|---|---|
| `user` (customer) | `/me` | Own profile, accounts, cards and transactions; buy with a card, pay an account |
| `admin` (bank staff) | `/admin/customers` | Customer, account and card management |
| `master` (operations) | `/dashboard` | **Only** the cluster dashboard |

**Status (M6):**
- **Admin:** sign in; search customers; create a customer (optionally with an online login); edit a profile (changing State to another region moves the customer's data fragment); delete a customer; open, edit (credit limit, block codes) and close accounts; issue cards and activate, block (with a reason) or unblock them; see each customer's transactions.
- **User:** sign in; see their accounts and cards; buy with a card (typing its security code and expiry, which the server checks), make a payment, and see their transactions, including declined ones with the reason.

- **Master:** sign in as `master` / `master-password`; the cluster dashboard (node status, ranges, throughput and latency charts, write acknowledgements), refreshed every 2 seconds. Its code is only downloaded by the master account.

## Run it

The API must be running on port 3000 (see `server/README.md`: `npm run db:start`, `npm run db:seed`, `npm run dev`). Then:

```bash
cd client/portal && npm install && npm run dev   # http://localhost:5173
```

Sample logins: `admin` / `admin-password`, `ada` / `password123` and `master` / `master-password`.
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
  components/   Layout, RequireAuth, CustomerForm, AccountsTable, CardsTable, TransactionsTable, ui (Field, Dialog, badges…)
  pages/        LoginPage; master/ (cluster dashboard); admin/ (customer list, new, detail + account dialogs + cards section); user/ (my accounts page, purchase and payment forms)
```

Notes:
- The session is kept in `sessionStorage`: it survives a reload and ends when the tab closes. Sign out also logs the token out on the server, and any 401 from the API returns you to the login page.
- The server does all money math that changes data (balances, open-to-buy, limit checks). The browser only formats amounts and adds them up for display (total available credit, the credit-used bar).
- Light and dark themes follow the OS setting, and the layout works down to phone width.
