import type { Region } from "../domain/regions.js";
import type { Account, AppUser, Customer, CustomerFields, Id, Money } from "../domain/types.js";
import type { Sql } from "../db/sql.js";

export interface LockOption {
  /** Take a row lock (SELECT … FOR UPDATE) so concurrent writers queue behind this txn. */
  forUpdate?: boolean;
}

export interface CustomerRepo {
  insert(fields: CustomerFields & { region: Region }): Promise<Customer>;
  findById(custNbr: Id, opts?: LockOption): Promise<Customer | null>;
  /** Matches q against the exact customer number, or part of first/last name or email. q=null lists all. */
  search(opts: { q: string | null; limit: number; offset: number }): Promise<Customer[]>;
  update(custNbr: Id, patch: Partial<CustomerFields> & { region?: Region }): Promise<Customer>;
  delete(custNbr: Id): Promise<void>;
}

export interface NewAccount {
  region: Region;
  custNbr: Id;
  creditLimit: Money;
  balance: Money;
  openToBuy: Money;
  transferToAccount: Id | null;
}

export interface AccountPatch {
  creditLimit?: Money;
  openToBuy?: Money;
  blockCode1?: string | null;
  blockCode2?: string | null;
  transferToAccount?: Id | null;
}

export interface AccountRepo {
  insert(account: NewAccount): Promise<Account>;
  findById(acctNbr: Id, opts?: LockOption): Promise<Account | null>;
  listByCustomer(custNbr: Id, opts?: LockOption): Promise<Account[]>;
  update(acctNbr: Id, patch: AccountPatch): Promise<Account>;
  /** Moves all of a customer's accounts to a new fragment (their State changed region). */
  setRegionForCustomer(custNbr: Id, region: Region): Promise<void>;
  delete(acctNbr: Id): Promise<void>;
}

export interface CardRepo {
  /** Returns the number of cards deleted. */
  deleteByAccount(acctNbr: Id): Promise<number>;
  setRegionForCustomer(custNbr: Id, region: Region): Promise<void>;
}

export interface UserRepo {
  insert(user: AppUser): Promise<void>;
  findByUsername(username: string): Promise<AppUser | null>;
  deleteByCustomer(custNbr: Id): Promise<void>;
}

export interface Repos {
  customers: CustomerRepo;
  accounts: AccountRepo;
  cards: CardRepo;
  users: UserRepo;
}

/** Repositories are bound to the transaction they run in. */
export type RepoFactory = (q: Sql) => Repos;
