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

Sample logins: `admin` / `admin-password` (bank staff) and `ada` / `password123` (customer 1).

To use the AWS cluster instead, copy `.env.example` to `.env` and fill in the node addresses. The certs come from `../certs`.

| Command | What it does |
|---|---|
| `npm run dev` / `npm start` | Start the API (with / without auto-restart) |
| `npm run db:start`, `npm run db:seed` | Local CockroachDB node and sample data |
| `npm test` | Unit tests (`node:test`, no database needed) |
| `npm run typecheck` | TypeScript check |

## Files

| File | What's in it | Design requirement |
|---|---|---|
| `src/index.ts` | Express app, `/health`, error handler | |
| `src/db.ts` | One pool per node with failover, `tx()` (serializable + retry), `serialize()` (per-customer queue) | Fault tolerance, transaction serialization |
| `src/auth.ts` | Login, logout, `requireLogin`, `requireAdmin` | Admin and user login modes |
| `src/customers.ts` | Customer routes and their SQL | Adding/removing users |
| `src/accounts.ts` | Account routes and their SQL | Adding/removing accounts |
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
| `POST /auth/login` | anyone | `{ username, password }` → `{ token, role, custNbr }` |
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

Customer fields: `firstName`, `middleName?`, `lastName`, `primPhoneNo`, `seconPhoneNo?`, `email`, `addressLine1`, `addressLine2?`, `addressLine3?`, `city`, `state` (two-letter US code).

Status codes: 400 bad input, 401 not logged in, 403 not allowed, 404 not found, 409 business rule or duplicate, 503 database unreachable or commit outcome unknown.
