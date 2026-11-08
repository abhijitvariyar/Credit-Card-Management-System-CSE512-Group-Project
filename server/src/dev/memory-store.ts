import type { Sql, TxRunner } from "../db/sql.js";
import type { Account, AppUser, Customer } from "../domain/types.js";
import type { RepoFactory } from "../repos/types.js";

/**
 * In-memory stand-in for the database, implementing the same repository interfaces as
 * the SQL repos. Used by the test suite and by `npm run dev:memory` (frontend work
 * without a cluster). Not a database: no persistence, single process only.
 */

interface CardStub {
  cardNbr: string;
  acctNbr: string;
  region: string;
}

export class MemoryStore {
  customers = new Map<string, Customer>();
  accounts = new Map<string, Account>();
  cards = new Map<string, CardStub>();
  users = new Map<string, AppUser>();
  private seq = 1000;

  nextId(): string {
    return String(++this.seq);
  }

  snapshot() {
    return structuredClone({
      customers: this.customers,
      accounts: this.accounts,
      cards: this.cards,
      users: this.users,
    });
  }

  restore(s: ReturnType<MemoryStore["snapshot"]>) {
    Object.assign(this, s);
  }
}

/** Runs each "transaction" against the store, rolling the store back if it throws. */
export class MemoryDb implements TxRunner {
  txCount = 0;
  constructor(private readonly store: MemoryStore) {}

  async tx<T>(fn: (q: Sql) => Promise<T>): Promise<T> {
    this.txCount++;
    const snap = this.store.snapshot();
    try {
      return await fn(unusedSql);
    } catch (err) {
      this.store.restore(snap);
      throw err;
    }
  }
}

const unusedSql: Sql = {
  query: () => Promise.reject(new Error("memory repos don't use SQL")),
};

export function memoryRepos(store: MemoryStore): RepoFactory {
  return () => ({
    customers: {
      async insert(fields) {
        const c: Customer = { custNbr: store.nextId(), ...fields };
        store.customers.set(c.custNbr, c);
        return { ...c };
      },
      async findById(id) {
        const c = store.customers.get(id);
        return c ? { ...c } : null;
      },
      async search({ q, limit, offset }) {
        const needle = q?.toLowerCase();
        return [...store.customers.values()]
          .filter(
            (c) =>
              !needle ||
              c.custNbr === q ||
              [c.firstName, c.lastName, c.email].some((v) => v.toLowerCase().includes(needle)),
          )
          .sort(
            (a, b) =>
              a.lastName.localeCompare(b.lastName) ||
              a.firstName.localeCompare(b.firstName) ||
              a.custNbr.localeCompare(b.custNbr),
          )
          .slice(offset, offset + limit)
          .map((c) => ({ ...c }));
      },
      async update(id, patch) {
        const c = { ...store.customers.get(id)!, ...stripUndefined(patch) };
        store.customers.set(id, c);
        return { ...c };
      },
      async delete(id) {
        store.customers.delete(id);
      },
    },
    accounts: {
      async insert(a) {
        const now = new Date();
        const acct: Account = {
          acctNbr: store.nextId(),
          dateCreated: now,
          dateModified: now,
          blockCode1: null,
          blockCode2: null,
          ...a,
        };
        store.accounts.set(acct.acctNbr, acct);
        return { ...acct };
      },
      async findById(id) {
        const a = store.accounts.get(id);
        return a ? { ...a } : null;
      },
      async listByCustomer(custNbr) {
        return [...store.accounts.values()].filter((a) => a.custNbr === custNbr).map((a) => ({ ...a }));
      },
      async update(id, patch) {
        const a = { ...store.accounts.get(id)!, ...stripUndefined(patch), dateModified: new Date() };
        store.accounts.set(id, a);
        return { ...a };
      },
      async setRegionForCustomer(custNbr, region) {
        for (const a of store.accounts.values()) if (a.custNbr === custNbr) a.region = region;
      },
      async delete(id) {
        store.accounts.delete(id);
      },
    },
    cards: {
      async deleteByAccount(acctNbr) {
        let n = 0;
        for (const [k, c] of store.cards) {
          if (c.acctNbr === acctNbr) {
            store.cards.delete(k);
            n++;
          }
        }
        return n;
      },
      async setRegionForCustomer(custNbr, region) {
        for (const c of store.cards.values()) {
          if (store.accounts.get(c.acctNbr)?.custNbr === custNbr) c.region = region;
        }
      },
    },
    users: {
      async insert(u) {
        store.users.set(u.username, { ...u });
      },
      async findByUsername(username) {
        const u = store.users.get(username);
        return u ? { ...u } : null;
      },
      async deleteByCustomer(custNbr) {
        for (const [k, u] of store.users) if (u.custNbr === custNbr) store.users.delete(k);
      },
    },
  });
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
