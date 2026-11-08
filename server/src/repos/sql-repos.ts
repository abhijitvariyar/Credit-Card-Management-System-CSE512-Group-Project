import type { Region } from "../domain/regions.js";
import type { Account, Customer, Role } from "../domain/types.js";
import { buildSet, type Sql } from "../db/sql.js";
import type {
  AccountRepo,
  CardRepo,
  CustomerRepo,
  LockOption,
  RepoFactory,
  UserRepo,
} from "./types.js";

/**
 * All SQL lives here. Table and column names follow the ER diagram in snake_case;
 * see sql/reference-schema.sql for the exact contract this code expects.
 */

const lock = (opts?: LockOption) => (opts?.forUpdate ? " FOR UPDATE" : "");

// ---------- customers (demo_info) ----------

const CUSTOMER_COLUMNS = {
  firstName: "first_name",
  middleName: "middle_name",
  lastName: "last_name",
  primPhoneNo: "prim_phone_no",
  seconPhoneNo: "secon_phone_no",
  email: "email",
  addressLine1: "address_line1",
  addressLine2: "address_line2",
  addressLine3: "address_line3",
  city: "city",
  state: "state",
  country: "country",
  region: "region",
} as const;

const CUSTOMER_SELECT = `cust_nbr::STRING AS cust_nbr, ${Object.values(CUSTOMER_COLUMNS).join(", ")}`;

interface CustomerRow {
  cust_nbr: string;
  region: Region;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  prim_phone_no: string;
  secon_phone_no: string | null;
  email: string;
  address_line1: string;
  address_line2: string | null;
  address_line3: string | null;
  city: string;
  state: string;
  country: string;
}

const toCustomer = (r: CustomerRow): Customer => ({
  custNbr: r.cust_nbr,
  region: r.region,
  firstName: r.first_name,
  middleName: r.middle_name,
  lastName: r.last_name,
  primPhoneNo: r.prim_phone_no,
  seconPhoneNo: r.secon_phone_no,
  email: r.email,
  addressLine1: r.address_line1,
  addressLine2: r.address_line2,
  addressLine3: r.address_line3,
  city: r.city,
  state: r.state,
  country: r.country,
});

function customerRepo(q: Sql): CustomerRepo {
  return {
    async insert(fields) {
      const keys = Object.keys(CUSTOMER_COLUMNS) as (keyof typeof CUSTOMER_COLUMNS)[];
      const cols = keys.map((k) => CUSTOMER_COLUMNS[k]);
      const values = keys.map((k) => fields[k] ?? null);
      const params = values.map((_, i) => `$${i + 1}`);
      const [row] = await q.query<CustomerRow>(
        `INSERT INTO demo_info (${cols.join(", ")}) VALUES (${params.join(", ")}) RETURNING ${CUSTOMER_SELECT}`,
        values,
      );
      return toCustomer(row!);
    },

    async findById(custNbr, opts) {
      const [row] = await q.query<CustomerRow>(
        `SELECT ${CUSTOMER_SELECT} FROM demo_info WHERE cust_nbr = $1${lock(opts)}`,
        [custNbr],
      );
      return row ? toCustomer(row) : null;
    },

    async search({ q: term, limit, offset }) {
      // Escape LIKE wildcards in user input; '\' is CockroachDB's default LIKE escape.
      const pattern = term === null ? null : `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      const rows = await q.query<CustomerRow>(
        `SELECT ${CUSTOMER_SELECT} FROM demo_info
          WHERE $1::STRING IS NULL
             OR cust_nbr::STRING = $1
             OR first_name ILIKE $2 OR last_name ILIKE $2 OR email ILIKE $2
          ORDER BY last_name, first_name, cust_nbr
          LIMIT $3 OFFSET $4`,
        [term, pattern, limit, offset],
      );
      return rows.map(toCustomer);
    },

    async update(custNbr, patch) {
      const { clause, values } = buildSet(patch, CUSTOMER_COLUMNS, 2);
      const [row] = await q.query<CustomerRow>(
        `UPDATE demo_info SET ${clause} WHERE cust_nbr = $1 RETURNING ${CUSTOMER_SELECT}`,
        [custNbr, ...values],
      );
      return toCustomer(row!);
    },

    async delete(custNbr) {
      await q.query(`DELETE FROM demo_info WHERE cust_nbr = $1`, [custNbr]);
    },
  };
}

// ---------- accounts (account_info) ----------

const ACCOUNT_SELECT = `acct_nbr::STRING AS acct_nbr, region, cust_nbr::STRING AS cust_nbr,
  date_created, date_modified, block_code1, block_code2,
  credit_limit::STRING AS credit_limit, balance::STRING AS balance, open_to_buy::STRING AS open_to_buy,
  transfer_to_account::STRING AS transfer_to_account`;

const ACCOUNT_PATCH_COLUMNS = {
  creditLimit: "credit_limit",
  openToBuy: "open_to_buy",
  blockCode1: "block_code1",
  blockCode2: "block_code2",
  transferToAccount: "transfer_to_account",
} as const;

interface AccountRow {
  acct_nbr: string;
  region: Region;
  cust_nbr: string;
  date_created: Date;
  date_modified: Date;
  block_code1: string | null;
  block_code2: string | null;
  credit_limit: string;
  balance: string;
  open_to_buy: string;
  transfer_to_account: string | null;
}

const toAccount = (r: AccountRow): Account => ({
  acctNbr: r.acct_nbr,
  region: r.region,
  custNbr: r.cust_nbr,
  dateCreated: r.date_created,
  dateModified: r.date_modified,
  blockCode1: r.block_code1,
  blockCode2: r.block_code2,
  creditLimit: r.credit_limit,
  balance: r.balance,
  openToBuy: r.open_to_buy,
  transferToAccount: r.transfer_to_account,
});

function accountRepo(q: Sql): AccountRepo {
  return {
    async insert(a) {
      const [row] = await q.query<AccountRow>(
        `INSERT INTO account_info
           (region, cust_nbr, date_created, date_modified, credit_limit, balance, open_to_buy, transfer_to_account)
         VALUES ($1, $2, now(), now(), $3, $4, $5, $6)
         RETURNING ${ACCOUNT_SELECT}`,
        [a.region, a.custNbr, a.creditLimit, a.balance, a.openToBuy, a.transferToAccount],
      );
      return toAccount(row!);
    },

    async findById(acctNbr, opts) {
      const [row] = await q.query<AccountRow>(
        `SELECT ${ACCOUNT_SELECT} FROM account_info WHERE acct_nbr = $1${lock(opts)}`,
        [acctNbr],
      );
      return row ? toAccount(row) : null;
    },

    async listByCustomer(custNbr, opts) {
      const rows = await q.query<AccountRow>(
        `SELECT ${ACCOUNT_SELECT} FROM account_info WHERE cust_nbr = $1 ORDER BY acct_nbr${lock(opts)}`,
        [custNbr],
      );
      return rows.map(toAccount);
    },

    async update(acctNbr, patch) {
      const { clause, values } = buildSet({ ...patch }, ACCOUNT_PATCH_COLUMNS, 2);
      const set = clause ? `${clause}, date_modified = now()` : "date_modified = now()";
      const [row] = await q.query<AccountRow>(
        `UPDATE account_info SET ${set} WHERE acct_nbr = $1 RETURNING ${ACCOUNT_SELECT}`,
        [acctNbr, ...values],
      );
      return toAccount(row!);
    },

    async setRegionForCustomer(custNbr, region) {
      await q.query(
        `UPDATE account_info SET region = $2, date_modified = now() WHERE cust_nbr = $1`,
        [custNbr, region],
      );
    },

    async delete(acctNbr) {
      await q.query(`DELETE FROM account_info WHERE acct_nbr = $1`, [acctNbr]);
    },
  };
}

// ---------- cards (card_info) — only what account management needs; full card ops are Phase 2 ----------

function cardRepo(q: Sql): CardRepo {
  return {
    async deleteByAccount(acctNbr) {
      const rows = await q.query(`DELETE FROM card_info WHERE acct_nbr = $1 RETURNING card_nbr`, [acctNbr]);
      return rows.length;
    },

    async setRegionForCustomer(custNbr, region) {
      await q.query(
        `UPDATE card_info SET region = $2
          WHERE acct_nbr IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1)`,
        [custNbr, region],
      );
    },
  };
}

// ---------- logins (app_users) ----------

interface UserRow {
  username: string;
  pw_hash: string;
  role: Role;
  cust_nbr: string | null;
}

function userRepo(q: Sql): UserRepo {
  return {
    async insert(u) {
      await q.query(
        `INSERT INTO app_users (username, pw_hash, role, cust_nbr) VALUES ($1, $2, $3, $4)`,
        [u.username, u.pwHash, u.role, u.custNbr],
      );
    },

    async findByUsername(username) {
      const [row] = await q.query<UserRow>(
        `SELECT username, pw_hash, role, cust_nbr::STRING AS cust_nbr FROM app_users WHERE username = $1`,
        [username],
      );
      return row ? { username: row.username, pwHash: row.pw_hash, role: row.role, custNbr: row.cust_nbr } : null;
    },

    async deleteByCustomer(custNbr) {
      await q.query(`DELETE FROM app_users WHERE cust_nbr = $1`, [custNbr]);
    },
  };
}

export const sqlRepos: RepoFactory = (q) => ({
  customers: customerRepo(q),
  accounts: accountRepo(q),
  cards: cardRepo(q),
  users: userRepo(q),
});
