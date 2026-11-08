import { customerKey } from "../db/serializer.js";
import { isZero, openToBuy, toCents } from "../domain/money.js";
import type { Account, Actor, Id, Money } from "../domain/types.js";
import { ConflictError, NotFoundError, ValidationError } from "../errors.js";
import type { AccountPatch, Repos } from "../repos/types.js";
import { assertCanAccessCustomer, isAdmin, type ServiceDeps } from "./deps.js";

export interface CreateAccountInput {
  creditLimit: Money;
  transferToAccount?: Id | null;
}

export interface UpdateAccountInput {
  creditLimit?: Money;
  blockCode1?: string | null;
  blockCode2?: string | null;
  transferToAccount?: Id | null;
}

export interface DeleteAccountResult {
  acctNbr: Id;
  deletedCards: number;
}

/**
 * Account writes are serialized per *customer* (the same key customer writes use), so a
 * customer deletion and a change to one of their accounts can never interleave.
 */
export class AccountService {
  constructor(private readonly deps: ServiceDeps) {}

  async create(custNbr: Id, input: CreateAccountInput): Promise<Account> {
    return this.deps.serializer.run(customerKey(custNbr), () =>
      this.deps.db.tx(async (q) => {
        const r = this.deps.repos(q);
        const customer = await r.customers.findById(custNbr, { forUpdate: true });
        if (!customer) throw new NotFoundError("Customer");
        if (input.transferToAccount) await assertAccountExists(r, input.transferToAccount);

        return r.accounts.insert({
          region: customer.region, // accounts live in their owner's fragment
          custNbr,
          creditLimit: input.creditLimit,
          balance: "0.00",
          openToBuy: input.creditLimit,
          transferToAccount: input.transferToAccount ?? null,
        });
      }),
    );
  }

  /** Non-owners get 404 rather than 403 so account numbers can't be probed. */
  async get(acctNbr: Id, actor: Actor): Promise<Account> {
    const account = await this.deps.db.tx((q) => this.deps.repos(q).accounts.findById(acctNbr));
    if (!account || (!isAdmin(actor) && account.custNbr !== actor.custNbr)) {
      throw new NotFoundError("Account");
    }
    return account;
  }

  async listForCustomer(custNbr: Id, actor: Actor): Promise<Account[]> {
    assertCanAccessCustomer(actor, custNbr);
    return this.deps.db.tx(async (q) => {
      const r = this.deps.repos(q);
      if (!(await r.customers.findById(custNbr))) throw new NotFoundError("Customer");
      return r.accounts.listByCustomer(custNbr);
    });
  }

  async update(acctNbr: Id, input: UpdateAccountInput): Promise<Account> {
    const owner = await this.ownerOf(acctNbr);
    return this.deps.serializer.run(customerKey(owner), () =>
      this.deps.db.tx(async (q) => {
        const r = this.deps.repos(q);
        const account = await r.accounts.findById(acctNbr, { forUpdate: true });
        if (!account) throw new NotFoundError("Account");

        const changes: AccountPatch = {};
        if (input.creditLimit !== undefined) {
          if (toCents(input.creditLimit) < toCents(account.balance)) {
            throw new ConflictError(
              `New credit limit ${input.creditLimit} is below the current balance ${account.balance}`,
            );
          }
          changes.creditLimit = input.creditLimit;
          changes.openToBuy = openToBuy(input.creditLimit, account.balance);
        }
        if (input.blockCode1 !== undefined) changes.blockCode1 = input.blockCode1;
        if (input.blockCode2 !== undefined) changes.blockCode2 = input.blockCode2;
        if (input.transferToAccount !== undefined) {
          if (input.transferToAccount === acctNbr) {
            throw new ValidationError("transferToAccount cannot be the account itself");
          }
          if (input.transferToAccount) await assertAccountExists(r, input.transferToAccount);
          changes.transferToAccount = input.transferToAccount;
        }
        return r.accounts.update(acctNbr, changes);
      }),
    );
  }

  /** Closes an account and removes its cards. Refused while the balance is non-zero. */
  async delete(acctNbr: Id): Promise<DeleteAccountResult> {
    const owner = await this.ownerOf(acctNbr);
    return this.deps.serializer.run(customerKey(owner), () =>
      this.deps.db.tx(async (q) => {
        const r = this.deps.repos(q);
        const account = await r.accounts.findById(acctNbr, { forUpdate: true });
        if (!account) throw new NotFoundError("Account");
        if (!isZero(account.balance)) {
          throw new ConflictError(`Account has a non-zero balance (${account.balance}) and cannot be closed`);
        }
        const deletedCards = await r.cards.deleteByAccount(acctNbr);
        await r.accounts.delete(acctNbr);
        return { acctNbr, deletedCards };
      }),
    );
  }

  /** Looks up which customer owns an account, to pick the serialization key. */
  private async ownerOf(acctNbr: Id): Promise<Id> {
    const account = await this.deps.db.tx((q) => this.deps.repos(q).accounts.findById(acctNbr));
    if (!account) throw new NotFoundError("Account");
    return account.custNbr;
  }
}

async function assertAccountExists(r: Repos, acctNbr: Id): Promise<void> {
  if (!(await r.accounts.findById(acctNbr))) {
    throw new ValidationError(`transferToAccount ${acctNbr} does not exist`);
  }
}
