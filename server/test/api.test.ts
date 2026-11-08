import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { ADMIN, buildTestApp, sampleCustomer } from "./helpers/fakes.js";

let t: ReturnType<typeof buildTestApp>;
let admin: string;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeEach(async () => {
  t = buildTestApp();
  admin = await t.tokenFor(ADMIN.username, ADMIN.password);
});

async function createCustomer(overrides: Record<string, unknown> = {}) {
  const res = await request(t.app).post("/customers").set(auth(admin)).send(sampleCustomer(overrides));
  expect(res.status).toBe(201);
  return res.body as { custNbr: string; region: string };
}

async function createAccount(custNbr: string, creditLimit: unknown = "5000") {
  const res = await request(t.app).post(`/customers/${custNbr}/accounts`).set(auth(admin)).send({ creditLimit });
  expect(res.status).toBe(201);
  return res.body as { acctNbr: string; openToBuy: string; balance: string; region: string };
}

describe("health", () => {
  it("is public and reports node status", async () => {
    const res = await request(t.app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.nodes).toHaveLength(1);
  });
});

describe("auth", () => {
  it("rejects bad credentials without revealing which part was wrong", async () => {
    const wrongPw = await request(t.app).post("/auth/login").send({ username: "admin", password: "nope" });
    const noUser = await request(t.app).post("/auth/login").send({ username: "ghost", password: "nope" });
    expect(wrongPw.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPw.body.error.message).toBe(noUser.body.error.message);
  });

  it("requires a token for protected routes", async () => {
    expect((await request(t.app).get("/customers/1")).status).toBe(401);
    expect((await request(t.app).get("/customers/1").set(auth("garbage"))).status).toBe(401);
  });

  it("users cannot call admin endpoints", async () => {
    await createCustomer({ login: { username: "ada", password: "password123" } });
    const user = await t.tokenFor("ada", "password123");
    const res = await request(t.app).post("/customers").set(auth(user)).send(sampleCustomer());
    expect(res.status).toBe(403);
  });
});

describe("customers", () => {
  it("creates a customer in the fragment for their state", async () => {
    const c = await createCustomer({ state: "ny" });
    expect(c.region).toBe("northeast");
    expect(c).toMatchObject({ firstName: "Ada", state: "NY", country: "US", middleName: null });
  });

  it("validates input and reports each bad field", async () => {
    const res = await request(t.app)
      .post("/customers")
      .set(auth(admin))
      .send(sampleCustomer({ email: "not-an-email", state: "XX" }));
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(["email", "state"]));
  });

  it("rejects non-US customers", async () => {
    const res = await request(t.app).post("/customers").set(auth(admin)).send(sampleCustomer({ country: "CA" }));
    expect(res.status).toBe(400);
  });

  it("creates a login and rejects a duplicate username", async () => {
    await createCustomer({ login: { username: "ada", password: "password123" } });
    const dup = await request(t.app)
      .post("/customers")
      .set(auth(admin))
      .send(sampleCustomer({ login: { username: "ADA", password: "password123" } }));
    expect(dup.status).toBe(409);
    // The failed create was rolled back: only one customer exists.
    expect(t.store.customers.size).toBe(1);
  });

  it("users can read only their own customer record", async () => {
    const mine = await createCustomer({ login: { username: "ada", password: "password123" } });
    const other = await createCustomer({ email: "bob@example.com" });
    const user = await t.tokenFor("ada", "password123");

    expect((await request(t.app).get(`/customers/${mine.custNbr}`).set(auth(user))).status).toBe(200);
    expect((await request(t.app).get(`/customers/${other.custNbr}`).set(auth(user))).status).toBe(403);
  });

  it("admin search matches name, email or exact number, with paging", async () => {
    const ada = await createCustomer();
    await createCustomer({ firstName: "Grace", lastName: "Hopper", email: "grace@navy.mil" });
    await createCustomer({ firstName: "Alan", lastName: "Turing", email: "alan@bletchley.uk" });

    const byName = await request(t.app).get("/customers?q=hop").set(auth(admin));
    expect(byName.status).toBe(200);
    expect(byName.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(["Hopper"]);

    const byNumber = await request(t.app).get(`/customers?q=${ada.custNbr}`).set(auth(admin));
    expect(byNumber.body.items).toHaveLength(1);

    const page1 = await request(t.app).get("/customers?limit=2").set(auth(admin));
    expect(page1.body).toMatchObject({ limit: 2, offset: 0, hasMore: true });
    expect(page1.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(["Hopper", "Lovelace"]);
    const page2 = await request(t.app).get("/customers?limit=2&offset=2").set(auth(admin));
    expect(page2.body).toMatchObject({ hasMore: false });
    expect(page2.body.items).toHaveLength(1);
  });

  it("search is admin-only and validates paging", async () => {
    await createCustomer({ login: { username: "ada", password: "password123" } });
    const user = await t.tokenFor("ada", "password123");
    expect((await request(t.app).get("/customers").set(auth(user))).status).toBe(403);
    expect((await request(t.app).get("/customers?limit=0").set(auth(admin))).status).toBe(400);
  });

  it("404s an unknown customer and 400s a non-numeric id", async () => {
    expect((await request(t.app).get("/customers/999999").set(auth(admin))).status).toBe(404);
    expect((await request(t.app).get("/customers/abc").set(auth(admin))).status).toBe(400);
  });

  it("moving to a state in another region moves the customer's accounts too", async () => {
    const c = await createCustomer({ state: "AZ" });
    const a = await createAccount(c.custNbr);
    expect(a.region).toBe("west");

    const res = await request(t.app).patch(`/customers/${c.custNbr}`).set(auth(admin)).send({ state: "TX" });
    expect(res.status).toBe(200);
    expect(res.body.region).toBe("south");
    expect(t.store.accounts.get(a.acctNbr)!.region).toBe("south");
  });

  it("rejects an empty patch", async () => {
    const c = await createCustomer();
    const res = await request(t.app).patch(`/customers/${c.custNbr}`).set(auth(admin)).send({});
    expect(res.status).toBe(400);
  });

  it("refuses to delete a customer with an outstanding balance", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr);
    t.store.accounts.get(a.acctNbr)!.balance = "12.34";

    const res = await request(t.app).delete(`/customers/${c.custNbr}`).set(auth(admin));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain("12.34");
    expect(t.store.customers.has(c.custNbr)).toBe(true);
  });

  it("deletes a customer with their accounts, cards and login", async () => {
    const c = await createCustomer({ login: { username: "ada", password: "password123" } });
    const a1 = await createAccount(c.custNbr);
    await createAccount(c.custNbr);
    t.store.cards.set("4111", { cardNbr: "4111", acctNbr: a1.acctNbr, region: "west" });

    const res = await request(t.app).delete(`/customers/${c.custNbr}`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ custNbr: c.custNbr, deletedAccounts: 2, deletedCards: 1 });
    expect(t.store.customers.size).toBe(0);
    expect(t.store.accounts.size).toBe(0);
    expect(t.store.users.has("ada")).toBe(false);
  });
});

describe("accounts", () => {
  it("opens an account with zero balance and open-to-buy = limit, in the owner's region", async () => {
    const c = await createCustomer({ state: "IL" });
    const a = await createAccount(c.custNbr, 2500);
    expect(a).toMatchObject({ balance: "0.00", openToBuy: "2500.00", creditLimit: "2500.00", region: "midwest" });
  });

  it("rejects invalid credit limits", async () => {
    const c = await createCustomer();
    for (const creditLimit of [0, -5, "abc", "1.234", 2_000_000]) {
      const res = await request(t.app)
        .post(`/customers/${c.custNbr}/accounts`)
        .set(auth(admin))
        .send({ creditLimit });
      expect(res.status, `creditLimit=${creditLimit}`).toBe(400);
    }
  });

  it("404s opening an account for an unknown customer", async () => {
    const res = await request(t.app).post("/customers/424242/accounts").set(auth(admin)).send({ creditLimit: 100 });
    expect(res.status).toBe(404);
  });

  it("recomputes open-to-buy when the limit changes", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr, "1000");
    t.store.accounts.get(a.acctNbr)!.balance = "250.50";

    const res = await request(t.app).patch(`/accounts/${a.acctNbr}`).set(auth(admin)).send({ creditLimit: "3000" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ creditLimit: "3000.00", openToBuy: "2749.50" });
  });

  it("refuses a credit limit below the current balance", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr, "1000");
    t.store.accounts.get(a.acctNbr)!.balance = "800.00";

    const res = await request(t.app).patch(`/accounts/${a.acctNbr}`).set(auth(admin)).send({ creditLimit: "500" });
    expect(res.status).toBe(409);
  });

  it("sets and clears block codes", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr);
    const set = await request(t.app).patch(`/accounts/${a.acctNbr}`).set(auth(admin)).send({ blockCode1: "F" });
    expect(set.body.blockCode1).toBe("F");
    const cleared = await request(t.app).patch(`/accounts/${a.acctNbr}`).set(auth(admin)).send({ blockCode1: null });
    expect(cleared.body.blockCode1).toBeNull();
  });

  it("validates transferToAccount", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr);
    const self = await request(t.app)
      .patch(`/accounts/${a.acctNbr}`)
      .set(auth(admin))
      .send({ transferToAccount: a.acctNbr });
    const missing = await request(t.app)
      .patch(`/accounts/${a.acctNbr}`)
      .set(auth(admin))
      .send({ transferToAccount: "777777" });
    expect(self.status).toBe(400);
    expect(missing.status).toBe(400);
  });

  it("owners see their accounts; other users get 404 (no probing)", async () => {
    const mine = await createCustomer({ login: { username: "ada", password: "password123" } });
    const other = await createCustomer({ email: "bob@example.com" });
    const myAcct = await createAccount(mine.custNbr);
    const otherAcct = await createAccount(other.custNbr);
    const user = await t.tokenFor("ada", "password123");

    expect((await request(t.app).get(`/accounts/${myAcct.acctNbr}`).set(auth(user))).status).toBe(200);
    expect((await request(t.app).get(`/accounts/${otherAcct.acctNbr}`).set(auth(user))).status).toBe(404);
    const list = await request(t.app).get(`/customers/${mine.custNbr}/accounts`).set(auth(user));
    expect(list.body.map((a: { acctNbr: string }) => a.acctNbr)).toEqual([myAcct.acctNbr]);
  });

  it("closes a zero-balance account and its cards; refuses one with a balance", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr);
    t.store.cards.set("4111", { cardNbr: "4111", acctNbr: a.acctNbr, region: "west" });

    t.store.accounts.get(a.acctNbr)!.balance = "1.00";
    expect((await request(t.app).delete(`/accounts/${a.acctNbr}`).set(auth(admin))).status).toBe(409);

    t.store.accounts.get(a.acctNbr)!.balance = "0.00";
    const res = await request(t.app).delete(`/accounts/${a.acctNbr}`).set(auth(admin));
    expect(res.body).toEqual({ acctNbr: a.acctNbr, deletedCards: 1 });
    expect(t.store.accounts.size).toBe(0);
    expect(t.store.cards.size).toBe(0);
  });
});

describe("server-side serialization", () => {
  it("concurrent limit changes on one customer's account run one at a time and all succeed", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr, "1000");

    const limits = Array.from({ length: 20 }, (_, i) => String(1000 + i * 10));
    const results = await Promise.all(
      limits.map((creditLimit) =>
        request(t.app).patch(`/accounts/${a.acctNbr}`).set(auth(admin)).send({ creditLimit }),
      ),
    );

    expect(results.every((r) => r.status === 200)).toBe(true);
    const final = t.store.accounts.get(a.acctNbr)!;
    // open-to-buy always matches the limit that was written last.
    expect(final.openToBuy).toBe(final.creditLimit);
  });

  it("an account change racing a customer delete never leaves an orphaned account", async () => {
    const c = await createCustomer();
    const a = await createAccount(c.custNbr);

    const [patch, del] = await Promise.all([
      request(t.app).patch(`/accounts/${a.acctNbr}`).set(auth(admin)).send({ blockCode1: "X" }),
      request(t.app).delete(`/customers/${c.custNbr}`).set(auth(admin)),
    ]);

    expect(del.status).toBe(200);
    expect([200, 404]).toContain(patch.status);
    expect(t.store.accounts.size).toBe(0);
  });
});

describe("errors", () => {
  it("returns 400 for malformed JSON", async () => {
    const res = await request(t.app)
      .post("/customers")
      .set(auth(admin))
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
  });

  it("returns 404 JSON for unknown routes", async () => {
    const res = await request(t.app).get("/nope").set(auth(admin));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
