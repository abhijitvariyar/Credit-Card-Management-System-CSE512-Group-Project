/**
 * Runs the real API (same routes, services and rules) over the in-memory store, seeded
 * with sample data, so the frontends can be built and demoed without a CockroachDB cluster.
 *
 *   npm run dev:memory        → http://localhost:3000
 *
 * Logins: admin / admin-password, ada / password123 (a customer). Data resets on restart.
 */
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { KeyedSerializer } from "../db/serializer.js";
import { openToBuy } from "../domain/money.js";
import { AccountService } from "../services/account-service.js";
import { AuthService } from "../services/auth-service.js";
import { CustomerService } from "../services/customer-service.js";
import { MemoryDb, MemoryStore, memoryRepos } from "./memory-store.js";

const PORT = Number(process.env.PORT ?? 3000);

const store = new MemoryStore();
const deps = { db: new MemoryDb(store), repos: memoryRepos(store), serializer: new KeyedSerializer() };
const services = {
  auth: new AuthService(deps, process.env.JWT_SECRET ?? "memory-mode-dev-secret", "8h"),
  customers: new CustomerService({ ...deps, hashPassword: (pw) => bcrypt.hash(pw, 4) }),
  accounts: new AccountService(deps),
};

await seed();

const app = createApp({
  ...services,
  nodeStatus: () => [{ node: "in-memory", healthy: true, lastError: null, lastCheckedAt: new Date().toISOString() }],
});
app.listen(PORT, () => {
  console.log(`In-memory API on :${PORT}  (logins: admin/admin-password, ada/password123)`);
});

async function seed() {
  store.users.set("admin", {
    username: "admin",
    pwHash: bcrypt.hashSync("admin-password", 4),
    role: "admin",
    custNbr: null,
  });

  const people: Array<[first: string, last: string, city: string, state: string]> = [
    ["Ada", "Lovelace", "Tempe", "AZ"],
    ["Grace", "Hopper", "New York", "NY"],
    ["Alan", "Turing", "Chicago", "IL"],
    ["Katherine", "Johnson", "Hampton", "VA"],
    ["Edsger", "Dijkstra", "Austin", "TX"],
    ["Barbara", "Liskov", "Boston", "MA"],
    ["Donald", "Knuth", "Palo Alto", "CA"],
    ["Frances", "Allen", "Minneapolis", "MN"],
    ["John", "Backus", "Seattle", "WA"],
    ["Margaret", "Hamilton", "Denver", "CO"],
    ["Leslie", "Lamport", "Philadelphia", "PA"],
    ["Radia", "Perlman", "Atlanta", "GA"],
  ];

  for (const [i, [firstName, lastName, city, state]] of people.entries()) {
    const handle = firstName.toLowerCase();
    const customer = await services.customers.create({
      firstName,
      middleName: null,
      lastName,
      primPhoneNo: `+1 555 010 ${String(1000 + i).slice(-4)}`,
      seconPhoneNo: null,
      email: `${handle}.${lastName.toLowerCase()}@example.com`,
      addressLine1: `${100 + i} Main St`,
      addressLine2: null,
      addressLine3: null,
      city,
      state,
      country: "US",
      login: i === 0 ? { username: "ada", password: "password123" } : undefined,
    });

    // Most customers get one or two accounts with varied balances.
    const accounts = i % 4 === 3 ? 0 : i % 3 === 0 ? 2 : 1;
    for (let a = 0; a < accounts; a++) {
      const limit = 2000 + ((i * 1750 + a * 3000) % 15000);
      const acct = await services.accounts.create(customer.custNbr, { creditLimit: limit.toFixed(2) });
      // Simulate past spending directly in the store (transactions don't exist yet).
      const balance = a === 0 ? (limit * ((i % 5) / 10)).toFixed(2) : "0.00";
      const stored = store.accounts.get(acct.acctNbr)!;
      stored.balance = balance;
      stored.openToBuy = openToBuy(stored.creditLimit, balance);
      if (i === 4) stored.blockCode1 = "F";
    }
  }
}
