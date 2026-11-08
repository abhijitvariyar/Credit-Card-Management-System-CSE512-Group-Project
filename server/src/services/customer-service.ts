import { customerKey } from "../db/serializer.js";
import { isZero } from "../domain/money.js";
import { regionForState } from "../domain/regions.js";
import type { Actor, Customer, CustomerFields, Id } from "../domain/types.js";
import { ConflictError, NotFoundError } from "../errors.js";
import { assertCanAccessCustomer, type ServiceDeps } from "./deps.js";

export interface CreateCustomerInput extends CustomerFields {
  /** Optionally create a "user" login tied to the new customer. */
  login?: { username: string; password: string };
}

export interface CustomerPage {
  items: Customer[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface DeleteCustomerResult {
  custNbr: Id;
  deletedAccounts: number;
  deletedCards: number;
}

export class CustomerService {
  constructor(private readonly deps: ServiceDeps & { hashPassword: (pw: string) => Promise<string> }) {}

  async create(input: CreateCustomerInput): Promise<Customer> {
    const { login, ...fields } = input;
    const region = regionForState(fields.state);
    // Hash before the transaction: it's slow and must not re-run if the txn retries.
    const pwHash = login ? await this.deps.hashPassword(login.password) : null;

    return this.deps.db.tx(async (q) => {
      const r = this.deps.repos(q);
      if (login && (await r.users.findByUsername(login.username))) {
        throw new ConflictError(`Username "${login.username}" is already taken`);
      }
      const customer = await r.customers.insert({ ...fields, region });
      if (login && pwHash) {
        await r.users.insert({ username: login.username, pwHash, role: "user", custNbr: customer.custNbr });
      }
      return customer;
    });
  }

  /** Admin search. Fetches one extra row to tell the client whether another page exists. */
  async search(q: string | null, limit: number, offset: number): Promise<CustomerPage> {
    const rows = await this.deps.db.tx((tx) =>
      this.deps.repos(tx).customers.search({ q, limit: limit + 1, offset }),
    );
    return { items: rows.slice(0, limit), limit, offset, hasMore: rows.length > limit };
  }

  async get(custNbr: Id, actor: Actor): Promise<Customer> {
    assertCanAccessCustomer(actor, custNbr);
    const customer = await this.deps.db.tx((q) => this.deps.repos(q).customers.findById(custNbr));
    if (!customer) throw new NotFoundError("Customer");
    return customer;
  }

  /**
   * Updates profile fields. If the State moves the customer to another region, the
   * customer's rows in every fragmented table move to the new partition in the same txn.
   */
  async update(custNbr: Id, patch: Partial<CustomerFields>): Promise<Customer> {
    return this.deps.serializer.run(customerKey(custNbr), () =>
      this.deps.db.tx(async (q) => {
        const r = this.deps.repos(q);
        const existing = await r.customers.findById(custNbr, { forUpdate: true });
        if (!existing) throw new NotFoundError("Customer");

        const region = patch.state ? regionForState(patch.state) : existing.region;
        const regionChanged = region !== existing.region;
        const updated = await r.customers.update(custNbr, regionChanged ? { ...patch, region } : patch);
        if (regionChanged) {
          await r.accounts.setRegionForCustomer(custNbr, region);
          await r.cards.setRegionForCustomer(custNbr, region);
        }
        return updated;
      }),
    );
  }

  /** Removes a customer with all their accounts, cards and login. Refused while any account has a balance. */
  async delete(custNbr: Id): Promise<DeleteCustomerResult> {
    return this.deps.serializer.run(customerKey(custNbr), () =>
      this.deps.db.tx(async (q) => {
        const r = this.deps.repos(q);
        const customer = await r.customers.findById(custNbr, { forUpdate: true });
        if (!customer) throw new NotFoundError("Customer");

        const accounts = await r.accounts.listByCustomer(custNbr, { forUpdate: true });
        const withBalance = accounts.filter((a) => !isZero(a.balance));
        if (withBalance.length > 0) {
          const list = withBalance.map((a) => `${a.acctNbr} (balance ${a.balance})`).join(", ");
          throw new ConflictError(`Customer has accounts with a non-zero balance: ${list}`);
        }

        let deletedCards = 0;
        for (const account of accounts) {
          deletedCards += await r.cards.deleteByAccount(account.acctNbr);
          await r.accounts.delete(account.acctNbr);
        }
        await r.users.deleteByCustomer(custNbr);
        await r.customers.delete(custNbr);
        return { custNbr, deletedAccounts: accounts.length, deletedCards };
      }),
    );
  }
}
