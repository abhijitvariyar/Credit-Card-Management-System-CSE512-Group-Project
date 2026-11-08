import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { KeyedSerializer } from "../../src/db/serializer.js";
import { MemoryDb, MemoryStore, memoryRepos } from "../../src/dev/memory-store.js";
import { AccountService } from "../../src/services/account-service.js";
import { AuthService } from "../../src/services/auth-service.js";
import { CustomerService } from "../../src/services/customer-service.js";

export const ADMIN = { username: "admin", password: "admin-password" };

/** A full app (real services, routes, auth) over the in-memory store. */
export function buildTestApp() {
  const store = new MemoryStore();
  const db = new MemoryDb(store);
  const deps = { db, repos: memoryRepos(store), serializer: new KeyedSerializer() };
  const services = {
    auth: new AuthService(deps, "test-secret-at-least-16-chars", "1h"),
    customers: new CustomerService({ ...deps, hashPassword: (pw) => bcrypt.hash(pw, 4) }),
    accounts: new AccountService(deps),
  };
  store.users.set(ADMIN.username, {
    username: ADMIN.username,
    pwHash: bcrypt.hashSync(ADMIN.password, 4),
    role: "admin",
    custNbr: null,
  });
  const app = createApp({
    ...services,
    nodeStatus: () => [{ node: "localhost:26257", healthy: true, lastError: null, lastCheckedAt: null }],
  });

  async function tokenFor(username: string, password: string): Promise<string> {
    const res = await request(app).post("/auth/login").send({ username, password });
    if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.token as string;
  }

  return { app, store, db, services, tokenFor };
}

export const sampleCustomer = (overrides: Record<string, unknown> = {}) => ({
  firstName: "Ada",
  lastName: "Lovelace",
  primPhoneNo: "+1 480 555 0100",
  email: "ada@example.com",
  addressLine1: "1 Analytical Way",
  city: "Tempe",
  state: "AZ",
  ...overrides,
});
