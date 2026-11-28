/**
 * Creates load-test customers through the API: one per state in turn (so all four region
 * fragments get data), each with one account and one activated card. Saves the cards to
 * scripts/out/cards.json for load.ts and conflicts.ts.
 *
 *   node scripts/setup.ts --customers 200
 */
import fs from "node:fs";
import { parseArgs } from "node:util";
import { STATES_BY_REGION } from "../src/regions.ts";
import { inParallel, login, must, OUT, printedExpiry, randomInt } from "./api.ts";

const { values } = parseArgs({ options: { customers: { type: "string", default: "100" } } });
const count = Number(values.customers);
const states = Object.values(STATES_BY_REGION).flat();

const token = await login();
const products: { prodCode: string }[] = await must(200, "GET", "/products", undefined, token);
const run = Date.now().toString(36); // keeps names unique when setup runs more than once
const start = Date.now();

const cards = await inParallel(count, 10, async (i) => {
  const customer = await must(201, "POST", "/customers", {
    firstName: "Load",
    lastName: `Tester ${run}-${i}`,
    primPhoneNo: "+1 555 000 0000",
    email: `load-${run}-${i}@example.com`,
    addressLine1: `${i} Test Street`,
    city: "Testville",
    state: states[i % states.length],
  }, token);
  const account = await must(201, "POST", `/customers/${customer.custNbr}/accounts`, { creditLimit: randomInt(10, 100) * 100 }, token);
  const card = await must(201, "POST", `/accounts/${account.acctNbr}/cards`, { prodCode: products[i % products.length]!.prodCode }, token);
  await must(200, "POST", `/cards/${card.cardNbr}/activate`, undefined, token);
  return {
    custNbr: customer.custNbr,
    region: customer.region,
    acctNbr: account.acctNbr,
    cardNbr: card.cardNbr,
    securityCode: card.securityCode,
    expiry: printedExpiry(card.dateExpired),
  };
});

fs.writeFileSync(OUT + "cards.json", JSON.stringify(cards, null, 1));
const byRegion = Object.groupBy(cards, (c) => c.region);
console.log(`Created ${count} customers with an account and an active card in ${((Date.now() - start) / 1000).toFixed(1)} s`);
console.log("Per region:", Object.fromEntries(Object.entries(byRegion).map(([r, list]) => [r, list!.length])));
console.log(`Saved ${OUT}cards.json`);
