/**
 * Conflict scenarios: requests that race for the same account, sent all at once. Each scenario
 * uses a fresh customer, states what must hold afterwards, and reports PASS or FAIL. A full
 * consistency check (check.ts) runs at the end.
 *
 *   node --env-file-if-exists=.env scripts/conflicts.ts      exit code 1 if anything fails
 */
import { closeDb } from "../src/db.ts";
import { checkConsistency } from "./check.ts";
import { call, login, must, printedExpiry } from "./api.ts";

const token = await login();
const results: { scenario: string; pass: boolean; details: string }[] = [];

/** A new customer with one account (the given limit) and one active card. */
async function newCard(creditLimit: number) {
  const n = Date.now() + Math.random();
  const c = await must(201, "POST", "/customers", {
    firstName: "Conflict", lastName: `Test ${n}`, primPhoneNo: "+1 555 000 0001",
    email: `conflict-${n}@example.com`, addressLine1: "1 Race Street", city: "Raceville", state: "CA",
  }, token);
  const a = await must(201, "POST", `/customers/${c.custNbr}/accounts`, { creditLimit }, token);
  const card = await must(201, "POST", `/accounts/${a.acctNbr}/cards`, { prodCode: "CLASSIC" }, token);
  await must(200, "POST", `/cards/${card.cardNbr}/activate`, undefined, token);
  return { custNbr: c.custNbr, acctNbr: a.acctNbr, cardNbr: card.cardNbr, securityCode: card.securityCode, expiry: printedExpiry(card.dateExpired) };
}

type Card = Awaited<ReturnType<typeof newCard>>;
const buy = (card: Card, amount: number) =>
  call("POST", "/transactions", { cardNbr: card.cardNbr, securityCode: card.securityCode, expiry: card.expiry, merchant: "Race", amount }, token);
const account = (card: Card) => must(200, "GET", `/accounts/${card.acctNbr}`, undefined, token);
const outcome = (r: { status: number; data: any }) => (r.status === 201 ? r.data.declineReason ?? "approved" : `HTTP ${r.status}`);
const tally = (list: string[]) => Object.entries(Object.groupBy(list, (x) => x)).map(([k, v]) => `${k} ×${v!.length}`).join(", ");

function report(scenario: string, pass: boolean, details: string) {
  results.push({ scenario, pass, details });
}

// 1. More purchases than the credit allows, all at once: exactly the affordable ones go through.
{
  const card = await newCard(1000);
  const replies = await Promise.all(Array.from({ length: 50 }, () => buy(card, 100)));
  const a = await account(card);
  const approved = replies.filter((r) => r.data?.status === "approved").length;
  report(
    "50 × $100 at once on a $1,000 limit",
    approved === 10 && a.balance === "1000.00" && a.openToBuy === "0.00",
    `${tally(replies.map(outcome))}; balance ${a.balance}, open-to-buy ${a.openToBuy}`,
  );
}

// 2. Purchases, payments and limit changes on one account at the same time.
{
  const card = await newCard(1000);
  const replies = await Promise.all([
    ...Array.from({ length: 30 }, () => buy(card, 40)),
    ...Array.from({ length: 10 }, () => call("POST", `/accounts/${card.acctNbr}/payments`, { amount: 25 }, token)),
    ...[1500, 600, 1500, 600, 2000].map((creditLimit) => call("PATCH", `/accounts/${card.acctNbr}`, { creditLimit }, token)),
  ]);
  const a = await account(card);
  const history: any[] = await must(200, "GET", `/customers/${card.custNbr}/transactions`, undefined, token);
  const net = history
    .filter((t) => t.status === "approved")
    .reduce((sum, t) => sum + (t.debitFlag ? 1 : -1) * Math.round(Number(t.transAmt) * 100), 0);
  const balance = Math.round(Number(a.balance) * 100);
  report(
    "30 purchases + 10 payments + 5 limit changes at once",
    balance === net && Number(a.openToBuy) === Number(a.creditLimit) - Number(a.balance) && Number(a.openToBuy) >= 0,
    `${tally(replies.map((r) => (r.data?.status ? outcome(r) : `HTTP ${r.status}`)))}; limit ${a.creditLimit}, balance ${a.balance} (history ${(net / 100).toFixed(2)}), open-to-buy ${a.openToBuy}`,
  );
}

// 3. The card is blocked while purchases are arriving: each one is either approved (before the
//    block) or declined as blocked, and the balance matches the approved ones.
{
  const card = await newCard(5000);
  const first = Array.from({ length: 20 }, () => buy(card, 10));
  const block = call("POST", `/cards/${card.cardNbr}/block`, { blockCode: "F" }, token);
  const second = Array.from({ length: 20 }, () => buy(card, 10));
  const replies = await Promise.all([...first, ...second]);
  await block;
  const a = await account(card);
  const outcomes = replies.map(outcome);
  const approved = outcomes.filter((o) => o === "approved").length;
  const after = outcome(await buy(card, 10));
  report(
    "card blocked while 40 purchases arrive",
    outcomes.every((o) => o === "approved" || o === "Card blocked") && a.balance === (approved * 10).toFixed(2) && after === "Card blocked",
    `${tally(outcomes)}; balance ${a.balance}; next purchase: ${after}`,
  );
}

// 4. The customer is deleted while purchases are arriving. Deleting is refused once a purchase
//    has made the balance non-zero, so "deleted" and "a purchase went through" never both happen.
{
  const card = await newCard(1000);
  const purchases = Array.from({ length: 10 }, () => buy(card, 5));
  const del = call("DELETE", `/customers/${card.custNbr}`, undefined, token);
  const replies = await Promise.all(purchases);
  const deleted = (await del).status;
  const approved = replies.filter((r) => r.data?.status === "approved").length;
  report(
    "customer deleted while 10 purchases arrive",
    (deleted === 200 && approved === 0) || (deleted === 409 && approved > 0),
    `delete → HTTP ${deleted}; purchases: ${tally(replies.map(outcome))}`,
  );
}

// Finally, the whole database must still be consistent.
const { counts, problems } = await checkConsistency();
await closeDb();
report("consistency check (whole database)", problems.length === 0, problems.length ? problems.slice(0, 3).join("; ") : `${counts.accounts} accounts, ${counts.transactions} transactions OK`);

for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.scenario}\n      ${r.details}`);
if (results.some((r) => !r.pass)) process.exitCode = 1;
