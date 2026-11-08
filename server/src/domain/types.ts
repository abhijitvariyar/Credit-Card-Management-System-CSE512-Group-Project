import type { Region } from "./regions.js";

/**
 * IDs are CockroachDB INT8 values. They can exceed JavaScript's safe-integer range,
 * so they are carried as decimal strings end to end. Money is carried as "123.45" strings.
 */
export type Id = string;
export type Money = string;

export type Role = "admin" | "user";

/** The authenticated caller, taken from the JWT. */
export interface Actor {
  username: string;
  role: Role;
  /** Set for role "user": the customer this login belongs to. */
  custNbr: Id | null;
}

/** demo_info */
export interface Customer {
  custNbr: Id;
  region: Region;
  firstName: string;
  middleName: string | null;
  lastName: string;
  primPhoneNo: string;
  seconPhoneNo: string | null;
  email: string;
  addressLine1: string;
  addressLine2: string | null;
  addressLine3: string | null;
  city: string;
  state: string;
  country: string;
}

export type CustomerFields = Omit<Customer, "custNbr" | "region">;

/** account_info */
export interface Account {
  acctNbr: Id;
  region: Region;
  custNbr: Id;
  dateCreated: Date;
  dateModified: Date;
  blockCode1: string | null;
  blockCode2: string | null;
  creditLimit: Money;
  balance: Money;
  openToBuy: Money;
  transferToAccount: Id | null;
}

/** app_users (login table; not in the original ER diagram) */
export interface AppUser {
  username: string;
  pwHash: string;
  role: Role;
  custNbr: Id | null;
}
