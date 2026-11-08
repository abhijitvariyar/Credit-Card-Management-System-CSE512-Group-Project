/**
 * Shapes returned by the server API (server/src/domain/types.ts, JSON-serialized:
 * IDs and money are strings, dates are ISO strings).
 */
export type Role = "admin" | "user";
export type Region = "west" | "midwest" | "south" | "northeast";

export interface Session {
  token: string;
  role: Role;
  custNbr: string | null;
  username: string;
}

export interface Customer {
  custNbr: string;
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

/** Editable customer fields as the forms hold them (empty string = no value). */
export type CustomerInput = Omit<Customer, "custNbr" | "region" | "country">;

export interface CustomerPage {
  items: Customer[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface Account {
  acctNbr: string;
  region: Region;
  custNbr: string;
  dateCreated: string;
  dateModified: string;
  blockCode1: string | null;
  blockCode2: string | null;
  creditLimit: string;
  balance: string;
  openToBuy: string;
  transferToAccount: string | null;
}

export interface FieldIssue {
  path: string;
  message: string;
}
