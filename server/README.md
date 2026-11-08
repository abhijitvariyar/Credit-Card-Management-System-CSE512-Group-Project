# Server — credit card management API

Express + TypeScript API over the 4-node CockroachDB cluster. Design and the distributed-systems models are in [ARCHITECTURE.md](ARCHITECTURE.md).

**Status:** auth, customer management (including search) and account management are done; the portal (`client/portal`) uses them. Card operations (issue / activate / block / unblock) come next.

## Setup

Requires Node 22+.

```bash
cd server
npm install
cp .env.example .env        # fill in DB_NODES, JWT_SECRET; certs come from ../certs
npm run create-admin -- admin   # prompts for a password (or set ADMIN_PASSWORD)
npm run dev                 # http://localhost:3000, restarts on changes
```

The database schema is owned by the DB workstream. The tables and columns this code expects are in [sql/reference-schema.sql](sql/reference-schema.sql).

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-reload |
| `npm run dev:memory` | Same API over an in-memory store with sample data; no database needed. Logins: `admin`/`admin-password`, `ada`/`password123` |
| `npm test` | Unit + API tests (in-memory, no database needed) |
| `npm run typecheck` | TypeScript check |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm run create-admin -- <name>` | Create an admin login |

## API

All responses are JSON. Errors look like `{ "error": { "code", "message", "details?" } }`.
IDs are numeric strings (CockroachDB INT8). Money is a string with two decimals, e.g. `"1500.00"`; requests may send numbers or strings.

Send `Authorization: Bearer <token>` (from `/auth/login`) on everything except `/health` and `/auth/login`.

| Method & path | Who | Notes |
|---|---|---|
| `GET /health` | public | 200 while any DB node is reachable, 503 otherwise; per-node status |
| `POST /auth/login` | public | `{ username, password }` → `{ token, role, custNbr }` |
| `GET /customers?q=&limit=&offset=` | admin | Search by exact customer number or part of name/email; `{ items, limit, offset, hasMore }` (limit 1–100, default 25) |
| `POST /customers` | admin | Customer fields (below) + optional `login: { username, password }` |
| `GET /customers/:custNbr` | admin, owner | |
| `PATCH /customers/:custNbr` | admin | Any customer fields; changing `state` to another region moves the customer's rows to that fragment |
| `DELETE /customers/:custNbr` | admin | 409 if any account has a non-zero balance; otherwise removes accounts, cards and login too |
| `POST /customers/:custNbr/accounts` | admin | `{ creditLimit, transferToAccount? }`; balance starts at 0, openToBuy = creditLimit |
| `GET /customers/:custNbr/accounts` | admin, owner | |
| `GET /accounts/:acctNbr` | admin, owner | Non-owners get 404 |
| `PATCH /accounts/:acctNbr` | admin | `creditLimit` (409 if below balance; openToBuy recalculated), `blockCode1`, `blockCode2`, `transferToAccount` (`null` clears) |
| `DELETE /accounts/:acctNbr` | admin | 409 if balance ≠ 0; removes the account's cards |

Customer fields: `firstName`, `middleName?`, `lastName`, `primPhoneNo`, `seconPhoneNo?`, `email`, `addressLine1`, `addressLine2?`, `addressLine3?`, `city`, `state` (two-letter US code), `country` (`"US"` only).

Status codes: 400 validation, 401 not logged in, 403 wrong role/not yours, 404 not found, 409 business rule or duplicate, 503 database unreachable or commit outcome unknown.

### Example

```bash
TOKEN=$(curl -s localhost:3000/auth/login -H 'content-type: application/json' \
  -d '{"username":"admin","password":"…"}' | jq -r .token)

curl -s localhost:3000/customers -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{
  "firstName":"Ada","lastName":"Lovelace","primPhoneNo":"+1 480 555 0100","email":"ada@example.com",
  "addressLine1":"1 Analytical Way","city":"Tempe","state":"AZ",
  "login":{"username":"ada","password":"password123"}}'
```

## Layout

```
src/
  config.ts           env parsing (fails fast on bad config)
  app.ts, index.ts    Express app and startup/shutdown
  container.ts        wires real dependencies
  api/                routes, zod request schemas, auth middleware, error → HTTP mapping
  services/           business rules (auth, customers, accounts)
  repos/              all SQL; repo interfaces in types.ts
  db/                 pool.ts (per-node pools + failover), tx.ts (serializable txns + retries),
                      serializer.ts (per-customer FIFO queue)
  domain/             regions (fragmentation key), money (exact cents math), types
  dev/                in-memory store + memory-mode server (also used by the tests)
test/                 vitest; helpers/fakes.ts runs the real app over src/dev/memory-store.ts
sql/                  reference schema for the DB workstream
```
