/**
 * Card operations (design: "issue new cards" and "card control features like blocking or
 * unblocking cards, activating newly issued cards"). Admins issue and control cards; a user
 * can read their own.
 *
 * Rules: a card is issued inactive, for an existing product, valid until the end of the month
 * three years from now. Activating needs a card that isn't active, blocked or expired.
 * Card writes use the owner's customer number as the serialize() key, like account writes.
 */
import { randomInt } from "node:crypto";
import { Router } from "express";
import { ownerOf } from "./accounts.ts";
import { canSee, currentUser, requireAdmin } from "./auth.ts";
import { write } from "./ack.ts";
import { tx } from "./db.ts";
import { checkBlockCode, checkId, fail, HttpError } from "./validate.ts";

/** Columns returned to the client, renamed to the API's camelCase names. */
const FIELDS = `card_nbr AS "cardNbr", region, acct_nbr AS "acctNbr", embosser_name AS "embosserName",
  card_info.prod_code AS "prodCode", date_issued AS "dateIssued", date_expired::STRING AS "dateExpired",
  security_code AS "securityCode", activation_flag AS "active",
  block_code1 AS "blockCode1", block_code2 AS "blockCode2",
  bill_addr_line1 AS "billAddrLine1", bill_addr_line2 AS "billAddrLine2", bill_addr_line3 AS "billAddrLine3"`;

export const cardRoutes = Router();

// The card products, for the "issue card" form.
cardRoutes.get("/products", async (_req, res) => {
  const products = await tx((sql) =>
    sql(`SELECT prod_code AS "prodCode", prod_name AS "prodName", interest_rate AS "interestRate"
           FROM product_info ORDER BY prod_code`),
  );
  res.json(products);
});

// All cards on all of a customer's accounts.
cardRoutes.get("/customers/:custNbr/cards", async (req, res) => {
  const custNbr = checkId(req.params.custNbr);
  if (!canSee(currentUser(res), custNbr)) throw new HttpError(403, "You can only see your own cards");
  const cards = await tx((sql) =>
    sql(
      `SELECT ${FIELDS}, prod_name AS "prodName" FROM card_info JOIN product_info USING (prod_code)
        WHERE acct_nbr IN (SELECT acct_nbr FROM account_info WHERE cust_nbr = $1)
        ORDER BY acct_nbr, date_issued`,
      [custNbr],
    ),
  );
  res.json(cards);
});

// Issue a new (inactive) card on an account. The name defaults to the customer's name and the
// billing address to theirs.
cardRoutes.post("/accounts/:acctNbr/cards", requireAdmin, async (req, res) => {
  const acctNbr = checkId(req.params.acctNbr);
  const prodCode = String(req.body?.prodCode ?? "").trim().toUpperCase();
  if (!prodCode) fail("prodCode", "is required");
  const name = String(req.body?.embosserName ?? "").trim().toUpperCase();
  if (name.length > 26) fail("embosserName", "must be at most 26 characters");

  const card = await write(await ownerOf(acctNbr), "issue card", async (sql) => {
    const [owner] = await sql(
      `SELECT a.region, d.first_name, d.last_name, d.address_line1, d.address_line2, d.address_line3
         FROM account_info a JOIN demo_info d ON d.cust_nbr = a.cust_nbr WHERE a.acct_nbr = $1`,
      [acctNbr],
    );
    if (!owner) throw new HttpError(404, "Account not found");
    const [product] = await sql("SELECT 1 FROM product_info WHERE prod_code = $1", [prodCode]);
    if (!product) fail("prodCode", `unknown product ${prodCode}`);

    // The card lives in its account's region fragment.
    const [row] = await sql(
      `INSERT INTO card_info (region, acct_nbr, card_nbr, embosser_name, prod_code, date_expired, security_code,
                              bill_addr_line1, bill_addr_line2, bill_addr_line3)
       VALUES ($1, $2, $3, $4, $5, (date_trunc('month', current_date) + INTERVAL '3 years 1 month' - INTERVAL '1 day')::DATE,
               $6, $7, $8, $9)
       RETURNING ${FIELDS}`,
      [
        owner.region,
        acctNbr,
        newCardNumber(),
        name || `${owner.first_name} ${owner.last_name}`.toUpperCase().slice(0, 26),
        prodCode,
        String(randomInt(0, 1000)).padStart(3, "0"),
        owner.address_line1,
        owner.address_line2,
        owner.address_line3,
      ],
    );
    return row;
  });
  res.status(201).json(card);
});

cardRoutes.post("/cards/:cardNbr/activate", requireAdmin, async (req, res) => {
  const card = await changeCard(checkCardNbr(req.params.cardNbr), "activate card", "activation_flag = true", [], (card) => {
    if (card.activation_flag) throw new HttpError(409, "The card is already active");
    if (card.block_code1 || card.block_code2) throw new HttpError(409, "The card is blocked; unblock it first");
    if (card.expired) throw new HttpError(409, "The card has expired");
  });
  res.json(card);
});

// Block with a reason code, e.g. L (lost), S (stolen) or F (fraud).
cardRoutes.post("/cards/:cardNbr/block", requireAdmin, async (req, res) => {
  const cardNbr = checkCardNbr(req.params.cardNbr);
  const code = checkBlockCode(req.body?.blockCode, "blockCode");
  if (!code) fail("blockCode", "is required");
  const card = await changeCard(cardNbr, "block card", "block_code1 = $2", [code], () => {});
  res.json(card);
});

cardRoutes.post("/cards/:cardNbr/unblock", requireAdmin, async (req, res) => {
  const card = await changeCard(checkCardNbr(req.params.cardNbr), "unblock card", "block_code1 = NULL, block_code2 = NULL", [], (card) => {
    if (!card.block_code1 && !card.block_code2) throw new HttpError(409, "The card isn't blocked");
  });
  res.json(card);
});

/**
 * Locks the card, lets `check` refuse the change, then applies `set` (SQL; $1 is the card
 * number, `params` are $2…). Runs in the owner's serialize() queue and is logged as `operation`.
 */
async function changeCard(cardNbr: string, operation: string, set: string, params: unknown[], check: (card: any) => void) {
  return write(await ownerOfCard(cardNbr), operation, async (sql) => {
    const [card] = await sql(
      `SELECT activation_flag, block_code1, block_code2, date_expired < current_date AS expired
         FROM card_info WHERE card_nbr = $1 FOR UPDATE`,
      [cardNbr],
    );
    if (!card) throw new HttpError(404, "Card not found");
    check(card);
    const [row] = await sql(`UPDATE card_info SET ${set} WHERE card_nbr = $1 RETURNING ${FIELDS}`, [cardNbr, ...params]);
    return row;
  });
}

/** The customer who owns a card: the serialize() key for writes to it. */
export async function ownerOfCard(cardNbr: string): Promise<string> {
  const [row] = await tx((sql) =>
    sql("SELECT a.cust_nbr FROM card_info c JOIN account_info a ON a.acct_nbr = c.acct_nbr WHERE c.card_nbr = $1", [cardNbr]),
  );
  if (!row) throw new HttpError(404, "Card not found");
  return row.cust_nbr;
}

function checkCardNbr(value: unknown): string {
  const text = String(value ?? "");
  if (!/^\d{16}$/.test(text)) fail("cardNbr", "must be a 16-digit card number");
  return text;
}

/** Luhn check digit for `digits`: the last digit of a card number, which catches typos. */
export function luhnDigit(digits: string): string {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) d = d * 2 > 9 ? d * 2 - 9 : d * 2; // double every second digit from the right
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

/** A card number passes the Luhn check (used again when validating transactions in M5). */
export const isCardNumber = (n: string) => /^\d{16}$/.test(n) && luhnDigit(n.slice(0, 15)) === n[15];

/** 16 digits: "4", 14 random digits, then the Luhn check digit. */
function newCardNumber(): string {
  let digits = "4";
  while (digits.length < 15) digits += randomInt(0, 10);
  return digits + luhnDigit(digits);
}
