/**
 * Customer management (design: "adding and removing accounts and users").
 * Admins search, create, edit and delete customers; a user can read their own record.
 *
 * Writes for one customer go through serialize(custNbr) and run one at a time.
 * Changing the State to one in another region moves all of the customer's rows to the
 * new region's fragment in the same transaction.
 */
import { Router } from "express";
import { canSee, currentUser, requireAdmin } from "./auth.ts";
import { recordAck, write } from "./ack.ts";
import { tx } from "./db.ts";
import { isUsState, regionForState } from "./regions.ts";
import { checkFields, checkId, fail, HttpError, type Rule } from "./validate.ts";

/** API field name → column in demo_info */
const COLUMNS: Record<string, string> = {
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
};

/** Columns returned to the client, renamed to the API's camelCase names. */
const FIELDS = `cust_nbr AS "custNbr", region, country, ${Object.entries(COLUMNS)
  .map(([field, column]) => `${column} AS "${field}"`)
  .join(", ")}`;

const isPhone = (v: string) => /^\+?[0-9 ()-]{7,20}$/.test(v);
const RULES: Record<string, Rule> = {
  firstName: { required: true, max: 50 },
  middleName: { max: 50 },
  lastName: { required: true, max: 50 },
  primPhoneNo: { required: true, max: 20, test: isPhone, message: "must be a phone number" },
  seconPhoneNo: { max: 20, test: isPhone, message: "must be a phone number" },
  email: { required: true, max: 254, test: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), message: "must be an email address" },
  addressLine1: { required: true, max: 100 },
  addressLine2: { max: 100 },
  addressLine3: { max: 100 },
  city: { required: true, max: 60 },
  state: { required: true, max: 2, test: isUsState, message: "must be a two-letter US state code" },
};

export const customerRoutes = Router();

// Search by customer number, name or email, one page at a time.
customerRoutes.get("/customers", requireAdmin, async (req, res) => {
  const q = String(req.query.q ?? "").trim() || null;
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const pattern = q && `%${q.replace(/[\\%_]/g, "\\$&")}%`; // match the text literally

  // Fetch one extra row to know whether there is another page.
  const rows = await tx((sql) =>
    sql(
      `SELECT ${FIELDS} FROM demo_info
        WHERE $1::STRING IS NULL OR cust_nbr::STRING = $1
           OR first_name ILIKE $2 OR last_name ILIKE $2 OR email ILIKE $2
        ORDER BY last_name, first_name, cust_nbr
        LIMIT $3 OFFSET $4`,
      [q, pattern, limit + 1, offset],
    ),
  );
  res.json({ items: rows.slice(0, limit), limit, offset, hasMore: rows.length > limit });
});

// Create a customer, optionally with a "user" login for the portal.
customerRoutes.post("/customers", requireAdmin, async (req, res) => {
  const fields = checkFields(req.body, RULES);
  fields.state = fields.state!.toUpperCase();
  if ((req.body?.country ?? "US") !== "US") fail("country", "only US customers are supported");
  const login = req.body?.login ? checkLogin(req.body.login) : null;

  const customer = await tx(async (sql) => {
    if (login && (await sql("SELECT 1 FROM app_users WHERE username = $1", [login.username])).length > 0) {
      throw new HttpError(409, `Username "${login.username}" is already taken`);
    }
    const columns = [...Object.keys(fields).map((f) => COLUMNS[f]), "region", "country"];
    const values = [...Object.values(fields), regionForState(fields.state!), "US"];
    const [row] = await sql(
      `INSERT INTO demo_info (${columns.join(", ")})
       VALUES (${values.map((_, i) => `$${i + 1}`).join(", ")})
       RETURNING ${FIELDS}`,
      values,
    );
    if (login) {
      await sql("INSERT INTO app_users (username, password, role, cust_nbr) VALUES ($1, $2, 'user', $3)", [
        login.username,
        login.password,
        row.custNbr,
      ]);
    }
    return row;
  });
  recordAck("create customer", customer.custNbr); // not queued: the customer number didn't exist yet
  res.status(201).json(customer);
});

customerRoutes.get("/customers/:custNbr", async (req, res) => {
  const custNbr = checkId(req.params.custNbr);
  if (!canSee(currentUser(res), custNbr)) throw new HttpError(403, "You can only see your own record");
  const [customer] = await tx((sql) => sql(`SELECT ${FIELDS} FROM demo_info WHERE cust_nbr = $1`, [custNbr]));
  if (!customer) throw new HttpError(404, "Customer not found");
  res.json(customer);
});

// Edit profile fields. A new State in another region moves the customer's rows to that fragment.
customerRoutes.patch("/customers/:custNbr", requireAdmin, async (req, res) => {
  const custNbr = checkId(req.params.custNbr);
  const fields = checkFields(req.body, RULES, true);
  if (Object.keys(fields).length === 0) throw new HttpError(400, "Provide at least one field to update");
  if (fields.state) fields.state = fields.state.toUpperCase();

  const customer = await write(custNbr, "update customer", async (sql) => {
    const [existing] = await sql("SELECT region FROM demo_info WHERE cust_nbr = $1 FOR UPDATE", [custNbr]);
    if (!existing) throw new HttpError(404, "Customer not found");

    const region = fields.state ? regionForState(fields.state) : existing.region;
    const columns = [...Object.keys(fields).map((f) => COLUMNS[f]), "region"];
    const values = [...Object.values(fields), region];
    const [row] = await sql(
      `UPDATE demo_info SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(", ")}
        WHERE cust_nbr = $1 RETURNING ${FIELDS}`,
      [custNbr, ...values],
    );

    if (region !== existing.region) {
      await sql("UPDATE account_info SET region = $2, date_modified = now() WHERE cust_nbr = $1", [custNbr, region]);
      for (const table of ["card_info", "trans_info"]) {
        await sql(`UPDATE ${table} SET region = $2 WHERE acct_nbr IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1)`, [
          custNbr,
          region,
        ]);
      }
    }
    return row;
  });
  res.json(customer);
});

// Delete a customer with their accounts, cards, transactions and login. Refused while any account has a balance.
customerRoutes.delete("/customers/:custNbr", requireAdmin, async (req, res) => {
  const custNbr = checkId(req.params.custNbr);

  const result = await write(custNbr, "delete customer", async (sql) => {
    const [customer] = await sql("SELECT 1 FROM demo_info WHERE cust_nbr = $1 FOR UPDATE", [custNbr]);
    if (!customer) throw new HttpError(404, "Customer not found");

    const accounts = await sql("SELECT acct_nbr, balance FROM account_info WHERE cust_nbr = $1 FOR UPDATE", [custNbr]);
    const withBalance = accounts.filter((a) => Number(a.balance) !== 0);
    if (withBalance.length > 0) {
      const list = withBalance.map((a) => `${a.acct_nbr} (balance ${a.balance})`).join(", ");
      throw new HttpError(409, `Customer has accounts with a non-zero balance: ${list}`);
    }

    await sql("DELETE FROM trans_info WHERE acct_nbr IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1)", [custNbr]);
    const cards = await sql(
      "DELETE FROM card_info WHERE acct_nbr IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1) RETURNING card_nbr",
      [custNbr],
    );
    // Other customers' accounts that transferred to these ones no longer have a transfer account.
    await sql(
      `UPDATE account_info SET transfer_to_account = NULL, date_modified = now()
        WHERE transfer_to_account IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1)`,
      [custNbr],
    );
    await sql("DELETE FROM account_info WHERE cust_nbr = $1", [custNbr]);
    await sql("DELETE FROM app_users WHERE cust_nbr = $1", [custNbr]);
    await sql("DELETE FROM demo_info WHERE cust_nbr = $1", [custNbr]);
    return { custNbr, deletedAccounts: accounts.length, deletedCards: cards.length };
  });
  res.json(result);
});

function checkLogin(login: any) {
  const username = String(login.username ?? "").trim().toLowerCase();
  const password = String(login.password ?? "");
  if (!/^[a-z0-9_.-]{3,50}$/.test(username)) fail("login.username", "3-50 characters: letters, digits, _ . -");
  if (password.length < 8) fail("login.password", "must be at least 8 characters");
  return { username, password };
}
