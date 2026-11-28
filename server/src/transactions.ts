/**
 * Transactions (design: "transaction handling when customers make transactions, including
 * validation of card details before approving"). A customer can buy with their own cards and
 * pay their own accounts; admins (and the load scripts, which log in as admin) can do both for
 * anyone.
 *
 * A purchase checks the card details (number, security code, expiry), the card's state and
 * the account's block codes, then charges the account only if open-to-buy covers the amount.
 * Declined purchases are saved too, with the reason. The money math is one guarded UPDATE in
 * SQL, inside the owner's serialize() queue and a SERIALIZABLE transaction, so concurrent
 * purchases can never push open-to-buy below 0.
 */
import { Router } from "express";
import { ownerOf } from "./accounts.ts";
import { canSee, currentUser } from "./auth.ts";
import { isCardNumber, ownerOfCard } from "./cards.ts";
import { write } from "./ack.ts";
import { tx, type Sql } from "./db.ts";
import { purchases } from "./metrics.ts";
import { checkFields, checkId, checkMoney, fail, HttpError } from "./validate.ts";

/** Columns returned to the client, renamed to the API's camelCase names. */
const FIELDS = `transaction_id AS "transactionId", region, acct_nbr AS "acctNbr", card_nbr AS "cardNbr",
  trans_amt AS "transAmt", dest_desc AS "destDesc", debit_flag AS "debitFlag",
  status, decline_reason AS "declineReason", ts`;

export const transactionRoutes = Router();

// A purchase. Answers 201 with status "approved" or "declined" (and the reason).
transactionRoutes.post("/transactions", async (req, res) => {
  const cardNbr = String(req.body?.cardNbr ?? "").replace(/\s/g, "");
  if (!isCardNumber(cardNbr)) fail("cardNbr", "is not a valid card number");
  const { securityCode, expiry, merchant } = checkFields(req.body, {
    securityCode: { required: true, max: 3, test: (v) => /^\d{3}$/.test(v), message: "must be 3 digits" },
    expiry: { required: true, max: 5, test: (v) => /^\d{2}\/\d{2}$/.test(v), message: "must look like MM/YY" },
    merchant: { required: true, max: 100 },
  });
  const amount = checkMoney(req.body?.amount, "amount");

  const owner = await ownerOfCard(cardNbr);
  // Someone else's card answers 404, like someone else's account.
  if (!canSee(currentUser(res), owner)) throw new HttpError(404, "Card not found");

  const transaction = await write(owner, "purchase", async (sql) => {
    const [card] = await sql(
      `SELECT c.region, c.acct_nbr, c.security_code, c.date_expired::STRING AS expires, c.activation_flag,
              c.date_expired < current_date AS expired,
              (c.block_code1 IS NOT NULL OR c.block_code2 IS NOT NULL) AS card_blocked,
              (a.block_code1 IS NOT NULL OR a.block_code2 IS NOT NULL) AS account_blocked
         FROM card_info c JOIN account_info a ON a.acct_nbr = c.acct_nbr
        WHERE c.card_nbr = $1
          FOR UPDATE OF a`,
      [cardNbr],
    );
    if (!card) throw new HttpError(404, "Card not found");

    // "2029-11-30" is printed on the card as "11/29".
    const printedExpiry = `${card.expires.slice(5, 7)}/${card.expires.slice(2, 4)}`;
    let reason =
      card.security_code !== securityCode ? "Wrong security code"
      : printedExpiry !== expiry ? "Wrong expiry date"
      : !card.activation_flag ? "Card not activated"
      : card.card_blocked ? "Card blocked"
      : card.expired ? "Card expired"
      : card.account_blocked ? "Account blocked"
      : null;

    if (!reason) {
      // Charge only if the available credit covers it.
      const charged = await sql(
        `UPDATE account_info SET balance = balance + $2, open_to_buy = open_to_buy - $2, date_modified = now()
          WHERE acct_nbr = $1 AND open_to_buy >= $2 RETURNING 1`,
        [card.acct_nbr, amount],
      );
      if (charged.length === 0) reason = "Insufficient credit";
    }
    return record(sql, { region: card.region, acctNbr: card.acct_nbr, cardNbr, amount, desc: merchant!, debit: true, reason });
  });
  purchases[transaction.status as "approved" | "declined"]++;
  res.status(201).json(transaction);
});

// A payment towards an account's balance. 409 if it is more than the balance.
transactionRoutes.post("/accounts/:acctNbr/payments", async (req, res) => {
  const acctNbr = checkId(req.params.acctNbr);
  const amount = checkMoney(req.body?.amount, "amount");
  const owner = await ownerOf(acctNbr);
  if (!canSee(currentUser(res), owner)) throw new HttpError(404, "Account not found");

  const transaction = await write(owner, "payment", async (sql) => {
    const [account] = await sql(
      `UPDATE account_info SET balance = balance - $2, open_to_buy = open_to_buy + $2, date_modified = now()
        WHERE acct_nbr = $1 AND balance >= $2 RETURNING region, balance`,
      [acctNbr, amount],
    );
    if (!account) throw new HttpError(409, "The payment is more than the account's balance");
    return record(sql, { region: account.region, acctNbr, cardNbr: null, amount, desc: "Payment", debit: false, reason: null });
  });
  res.status(201).json(transaction);
});

// The customer's latest 100 transactions on all their accounts, newest first.
transactionRoutes.get("/customers/:custNbr/transactions", async (req, res) => {
  const custNbr = checkId(req.params.custNbr);
  if (!canSee(currentUser(res), custNbr)) throw new HttpError(403, "You can only see your own transactions");
  const rows = await tx((sql) =>
    sql(
      `SELECT ${FIELDS} FROM trans_info
        WHERE acct_nbr IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1)
        ORDER BY ts DESC, transaction_id DESC LIMIT 100`,
      [custNbr],
    ),
  );
  res.json(rows);
});

/** Saves one transaction row (approved when there is no decline reason) and returns it. */
async function record(
  sql: Sql,
  t: { region: string; acctNbr: string; cardNbr: string | null; amount: string; desc: string; debit: boolean; reason: string | null },
) {
  const [row] = await sql(
    `INSERT INTO trans_info (region, acct_nbr, card_nbr, trans_amt, dest_desc, debit_flag, status, decline_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${FIELDS}`,
    [t.region, t.acctNbr, t.cardNbr, t.amount, t.desc, t.debit, t.reason ? "declined" : "approved", t.reason],
  );
  return row;
}
