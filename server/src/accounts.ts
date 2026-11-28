/**
 * Account management. Admins open, edit and close accounts; a user can read their own.
 *
 * Rules: a new account starts with balance 0 and open-to-buy = credit limit.
 * open_to_buy is always credit_limit - balance, the limit can't go below the balance,
 * and an account can only be closed when its balance is 0.
 * Account writes use the owner's customer number as the serialize() key, the same key
 * customer writes use, so deleting a customer can never interleave with an account change.
 */
import { Router } from "express";
import { canSee, currentUser, requireAdmin } from "./auth.ts";
import { write } from "./ack.ts";
import { tx, type Sql } from "./db.ts";
import { checkBlockCode, checkId, checkMoney, fail, HttpError } from "./validate.ts";

/** Columns returned to the client, renamed to the API's camelCase names. */
const FIELDS = `acct_nbr AS "acctNbr", region, cust_nbr AS "custNbr",
  date_created AS "dateCreated", date_modified AS "dateModified",
  block_code1 AS "blockCode1", block_code2 AS "blockCode2",
  credit_limit AS "creditLimit", balance, open_to_buy AS "openToBuy",
  transfer_to_account AS "transferToAccount"`;

export const accountRoutes = Router();

accountRoutes.post("/customers/:custNbr/accounts", requireAdmin, async (req, res) => {
  const custNbr = checkId(req.params.custNbr);
  const creditLimit = checkMoney(req.body?.creditLimit, "creditLimit");
  const transferTo = req.body?.transferToAccount ? checkId(req.body.transferToAccount, "transferToAccount") : null;

  const account = await write(custNbr, "open account", async (sql) => {
    const [customer] = await sql("SELECT region FROM demo_info WHERE cust_nbr = $1 FOR UPDATE", [custNbr]);
    if (!customer) throw new HttpError(404, "Customer not found");
    if (transferTo) await mustExist(sql, transferTo);

    // The account lives in its owner's region fragment.
    const [row] = await sql(
      `INSERT INTO account_info (region, cust_nbr, credit_limit, balance, open_to_buy, transfer_to_account)
       VALUES ($1, $2, $3, 0, $3, $4) RETURNING ${FIELDS}`,
      [customer.region, custNbr, creditLimit, transferTo],
    );
    return row;
  });
  res.status(201).json(account);
});

accountRoutes.get("/customers/:custNbr/accounts", async (req, res) => {
  const custNbr = checkId(req.params.custNbr);
  if (!canSee(currentUser(res), custNbr)) throw new HttpError(403, "You can only see your own accounts");

  const accounts = await tx(async (sql) => {
    const [customer] = await sql("SELECT 1 FROM demo_info WHERE cust_nbr = $1", [custNbr]);
    if (!customer) throw new HttpError(404, "Customer not found");
    return sql(`SELECT ${FIELDS} FROM account_info WHERE cust_nbr = $1 ORDER BY acct_nbr`, [custNbr]);
  });
  res.json(accounts);
});

accountRoutes.get("/accounts/:acctNbr", async (req, res) => {
  const acctNbr = checkId(req.params.acctNbr);
  const [account] = await tx((sql) => sql(`SELECT ${FIELDS} FROM account_info WHERE acct_nbr = $1`, [acctNbr]));
  // Someone else's account answers 404 (not 403), so account numbers can't be probed.
  if (!account || !canSee(currentUser(res), account.custNbr)) throw new HttpError(404, "Account not found");
  res.json(account);
});

// Change the credit limit (open-to-buy follows), the block codes or the transfer account.
accountRoutes.patch("/accounts/:acctNbr", requireAdmin, async (req, res) => {
  const acctNbr = checkId(req.params.acctNbr);
  const body = req.body ?? {};
  const creditLimit = body.creditLimit === undefined ? undefined : checkMoney(body.creditLimit, "creditLimit");
  const blockCode1 = body.blockCode1 === undefined ? undefined : checkBlockCode(body.blockCode1, "blockCode1");
  const blockCode2 = body.blockCode2 === undefined ? undefined : checkBlockCode(body.blockCode2, "blockCode2");
  const transferTo =
    body.transferToAccount === undefined ? undefined
    : body.transferToAccount === null ? null
    : checkId(body.transferToAccount, "transferToAccount");
  if (transferTo === acctNbr) fail("transferToAccount", "cannot be the account itself");
  if ([creditLimit, blockCode1, blockCode2, transferTo].every((v) => v === undefined)) {
    throw new HttpError(400, "Provide at least one field to update");
  }

  const account = await write(await ownerOf(acctNbr), "update account", async (sql) => {
    const [current] = await sql("SELECT balance FROM account_info WHERE acct_nbr = $1 FOR UPDATE", [acctNbr]);
    if (!current) throw new HttpError(404, "Account not found");

    const sets = ["date_modified = now()"];
    const params: unknown[] = [acctNbr];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (creditLimit !== undefined) {
      if (Number(creditLimit) < Number(current.balance)) {
        throw new HttpError(409, `New credit limit ${creditLimit} is below the current balance ${current.balance}`);
      }
      set("credit_limit", creditLimit);
      sets.push(`open_to_buy = $${params.length}::DECIMAL - balance`);
    }
    if (blockCode1 !== undefined) set("block_code1", blockCode1);
    if (blockCode2 !== undefined) set("block_code2", blockCode2);
    if (transferTo !== undefined) {
      if (transferTo) await mustExist(sql, transferTo);
      set("transfer_to_account", transferTo);
    }

    const [row] = await sql(`UPDATE account_info SET ${sets.join(", ")} WHERE acct_nbr = $1 RETURNING ${FIELDS}`, params);
    return row;
  });
  res.json(account);
});

// Close an account and remove its cards and transactions. Refused while the balance isn't 0.
// Accounts that named it as their transfer account get that link cleared.
accountRoutes.delete("/accounts/:acctNbr", requireAdmin, async (req, res) => {
  const acctNbr = checkId(req.params.acctNbr);

  const result = await write(await ownerOf(acctNbr), "close account", async (sql) => {
    const [account] = await sql("SELECT balance FROM account_info WHERE acct_nbr = $1 FOR UPDATE", [acctNbr]);
    if (!account) throw new HttpError(404, "Account not found");
    if (Number(account.balance) !== 0) {
      throw new HttpError(409, `Account has a non-zero balance (${account.balance}) and cannot be closed`);
    }
    await sql("DELETE FROM trans_info WHERE acct_nbr = $1", [acctNbr]);
    const cards = await sql("DELETE FROM card_info WHERE acct_nbr = $1 RETURNING card_nbr", [acctNbr]);
    // Other accounts that transferred to this one no longer have a transfer account.
    await sql("UPDATE account_info SET transfer_to_account = NULL, date_modified = now() WHERE transfer_to_account = $1", [acctNbr]);
    await sql("DELETE FROM account_info WHERE acct_nbr = $1", [acctNbr]);
    return { acctNbr, deletedCards: cards.length };
  });
  res.json(result);
});

/** The customer who owns an account: the serialize() key for writes to it. */
export async function ownerOf(acctNbr: string): Promise<string> {
  const [row] = await tx((sql) => sql("SELECT cust_nbr FROM account_info WHERE acct_nbr = $1", [acctNbr]));
  if (!row) throw new HttpError(404, "Account not found");
  return row.cust_nbr;
}

async function mustExist(sql: Sql, acctNbr: string) {
  const [row] = await sql("SELECT 1 FROM account_info WHERE acct_nbr = $1", [acctNbr]);
  if (!row) fail("transferToAccount", `account ${acctNbr} does not exist`);
}
