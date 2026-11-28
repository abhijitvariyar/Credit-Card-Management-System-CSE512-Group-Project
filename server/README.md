# Server: credit card management API

Express + TypeScript API over the CockroachDB cluster. The design and the distributed-systems models are in `docs/ARCHITECTURE.md`.

Kept small on purpose (see "Special Instructions" in `docs/design.md`): there are only two libraries (`express`, `pg`). Node 24 runs the `.ts` files directly, with no build step. Login and logout are real, but passwords are stored in plain text because the app only runs on localhost.

## Run it

Requires Node 24+ and the `cockroach` binary.

```bash
cd server
npm install

# Local database (in memory, resets on restart). Run these in a second terminal.
npm run db:start          # single CockroachDB node on localhost:26257, UI on :8080
npm run db:seed           # tables + sample data

npm run dev               # API on http://localhost:3000, restarts on changes
```

Sample logins: `admin` / `admin-password` (bank staff), `ada` / `password123` (customer 1), and `master` / `master-password` (cluster dashboard only; set in `.env`, not the database). The seed also has 3 card products, 5 cards (active, not activated and blocked) and a transaction history that adds up to every balance.

To use the AWS cluster instead, create `server/.env` (gitignored). Without it the server uses the local node (`localhost:26257`, user `root`, no certs).

```bash
PORT=3000
DB_NODES=<node1-ip>:26257,<node2-ip>:26257,<node3-ip>:26257,<node4-ip>:26257  # host:sqlPort[:httpPort], one per node; HTTP port defaults to 8080
DB_NAME=bank
DB_USER=<sql-user>
DB_PASSWORD=
DB_CERTS_DIR=../certs   # holds ca.crt and client.<DB_USER>.crt / .key
MASTER_USERNAME=master  # the dashboard-only login (default master / master-password)
MASTER_PASSWORD=<choose one>
```

| Command | What it does |
|---|---|
| `npm run dev` / `npm start` | Start the API (with / without auto-restart) |
| `npm run db:start`, `npm run db:seed` | Local CockroachDB node and sample data |
| `npm test` | Unit tests (`node:test`, no database needed) |
| `npm run typecheck` | TypeScript check |

## Test scripts (`scripts/`)

Run them against a running server (`API_URL`, default `http://localhost:3000`). `check` and `conflicts` also read the database directly, using the same `.env` as the server. Output goes to `scripts/out/` (gitignored).

| Command | What it does |
|---|---|
| `npm run load:setup -- --customers 200` | Creates customers across all states (so all 4 regions), each with an account and an active card; saves `out/cards.json` |
| `npm run load -- --seconds 30 --rate 100 [--hot 0.5] [--bad-cvv 0.02] [--payments 0.05] [--label name]` | Sends purchases and payments at a fixed rate. `--hot` sends that share to 5 cards, to force conflicts. Writes every request to `out/load-<label>.csv` and adds a row (throughput, p50/p95/p99, outcomes) to `out/summary.csv` |
| `npm run conflicts` | Races on one account: 50 purchases over the limit, purchases + payments + limit changes, blocking mid-burst, deleting mid-burst. PASS/FAIL each, then a full consistency check |
| `npm run check` | Consistency check in one snapshot (safe during load): balance = approved purchases - payments, open-to-buy = limit - balance ≥ 0, every row in its customer's region. Exit code 1 on any problem |

## Files

| File | What's in it | Design requirement |
|---|---|---|
| `src/index.ts` | Express app, `/health`, error handler | |
| `src/db.ts` | One pool per node with failover, `tx()` (serializable + retry), `serialize()` (per-customer queue) | Fault tolerance, transaction serialization |
| `src/auth.ts` | Login (incl. master from `.env`), logout, `requireLogin`, `requireRole`, `refuseMaster` | Admin, user and master login modes |
| `src/customers.ts` | Customer routes and their SQL | Adding/removing users |
| `src/accounts.ts` | Account routes and their SQL | Adding/removing accounts |
| `src/cards.ts` | Card routes and their SQL, Luhn card numbers | Issuing cards, card controls |
| `src/transactions.ts` | Purchases (card validation), payments, history | Transaction handling |
| `src/ack.ts` | `write()` (serialize + transaction + ack) and the write-ack log | Write acknowledgement |
| `src/metrics.ts` | 2 s cluster monitor, request timing, `GET /metrics` | Cluster dashboard |
| `src/regions.ts` | State → US Census region | Horizontal fragmentation |
| `src/validate.ts` | Request checks and `HttpError` | |
| `sql/schema.sql` | Tables the server expects (the DB teammate owns the real schema) | |
| `sql/seed.sql` | Sample data | |

## API

JSON in and out. Errors look like `{ "error": { "message", "details?" } }`, where `details` lists `{ path, message }` per bad field. IDs are numeric strings, and money is a string such as `"1500.00"`.

Send `Authorization: Bearer <token>` (the token comes from `/auth/login`) on everything except `/health` and `/auth/login`.

| Method & path | Who | Notes |
|---|---|---|
| `GET /health` | anyone | Status of each DB node; 503 if none is reachable |
| `GET /metrics` | master | Latest cluster snapshot (refreshed every 2 s): node status and CockroachDB metrics, request rate and latency, retries, failovers, write-ack counts |
| `POST /auth/login` | anyone | `{ username, password }` → `{ token, role, custNbr }`; role is `admin`, `user` or `master`. Master can only call `/metrics` (403 elsewhere) |
| `POST /auth/logout` | anyone | Forgets the token |
| `GET /customers?q=&limit=&offset=` | admin | Search by customer number, name or email → `{ items, limit, offset, hasMore }` |
| `POST /customers` | admin | Customer fields + optional `login: { username, password }` |
| `GET /customers/:custNbr` | admin, that customer | |
| `PATCH /customers/:custNbr` | admin | Changing `state` to another region moves the customer's rows to that fragment |
| `DELETE /customers/:custNbr` | admin | 409 if any account has a balance; otherwise also removes accounts, cards and login |
| `POST /customers/:custNbr/accounts` | admin | `{ creditLimit, transferToAccount? }`; balance 0, openToBuy = creditLimit |
| `GET /customers/:custNbr/accounts` | admin, that customer | |
| `GET /accounts/:acctNbr` | admin, owner | Other users get 404 |
| `PATCH /accounts/:acctNbr` | admin | `creditLimit` (409 if below the balance; openToBuy follows), `blockCode1`, `blockCode2`, `transferToAccount` |
| `DELETE /accounts/:acctNbr` | admin | 409 if balance ≠ 0; removes the account's cards |
| `GET /products` | logged in | Card products → `[{ prodCode, prodName, interestRate }]` |
| `GET /customers/:custNbr/cards` | admin, that customer | All cards on the customer's accounts, with `prodName` |
| `POST /accounts/:acctNbr/cards` | admin | `{ prodCode, embosserName? }` → a new **inactive** card: 16-digit Luhn number, 3-digit security code, expires at the end of the month 3 years out. Name defaults to the customer's; billing address is copied from theirs |
| `POST /cards/:cardNbr/activate` | admin | 409 if already active, blocked or expired |
| `POST /cards/:cardNbr/block` | admin | `{ blockCode }`, e.g. `L` lost, `S` stolen, `F` fraud (sets `blockCode1`) |
| `POST /cards/:cardNbr/unblock` | admin | Clears both block codes; 409 if the card isn't blocked |
| `POST /transactions` | admin, card owner | Purchase: `{ cardNbr, securityCode, expiry: "MM/YY", merchant, amount }`. Always 201 with `status: "approved"` or `"declined"` and a `declineReason` (wrong security code or expiry, card not activated / blocked / expired, account blocked, insufficient credit). 400 for a malformed or non-Luhn card number; 404 for an unknown card or someone else's |
| `POST /accounts/:acctNbr/payments` | admin, account owner | `{ amount }` lowers the balance; 409 if it is more than the balance |
| `GET /customers/:custNbr/transactions` | admin, that customer | Latest 100, newest first. Purchases have `debitFlag: true`; payments `false` and no card |

Customer fields: `firstName`, `middleName?`, `lastName`, `primPhoneNo`, `seconPhoneNo?`, `email`, `addressLine1`, `addressLine2?`, `addressLine3?`, `city`, `state` (two-letter US code).

Status codes: 400 bad input, 401 not logged in, 403 not allowed, 404 not found, 409 business rule or duplicate, 503 database unreachable or commit outcome unknown.
