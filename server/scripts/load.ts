/**
 * Load simulator: sends purchases (and some payments) at a fixed rate, as many card holders
 * shopping at once, using the cards from setup.ts. Requests are sent on schedule whether or
 * not earlier ones have answered, so slow answers show up as latency, not as a lower rate.
 *
 *   node scripts/load.ts --seconds 30 --rate 50 [--hot 0.3] [--bad-cvv 0.02] [--payments 0.05] [--label baseline]
 *
 *   --hot       share of purchases that go to the first --hot-cards cards (conflicts on purpose)
 *   --bad-cvv   share of purchases sent with a wrong security code (should be declined)
 *   --payments  share of requests that are payments instead of purchases
 *
 * Writes every request to scripts/out/load-<label>.csv and adds one summary row to
 * scripts/out/summary.csv, for comparing runs in the experiments.
 */
import fs from "node:fs";
import { parseArgs } from "node:util";
import { appendCsv, call, login, OUT, percentile, randomInt, sleep, writeCsv, type Reply } from "./api.ts";

const { values: opt } = parseArgs({
  options: {
    seconds: { type: "string", default: "30" },
    rate: { type: "string", default: "50" },
    hot: { type: "string", default: "0" },
    "hot-cards": { type: "string", default: "5" },
    "bad-cvv": { type: "string", default: "0.02" },
    payments: { type: "string", default: "0.05" },
    label: { type: "string", default: new Date().toISOString().slice(0, 19).replace(/[-:]/g, "") },
  },
});
const seconds = Number(opt.seconds);
const rate = Number(opt.rate);

type Card = { acctNbr: string; cardNbr: string; securityCode: string; expiry: string };
const cards: Card[] = JSON.parse(fs.readFileSync(OUT + "cards.json", "utf8"));
const hotCards = cards.slice(0, Number(opt["hot-cards"]));
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

const token = await login();
const rows: Record<string, unknown>[] = [];
const inFlight: Promise<void>[] = [];

/** One simulated customer action; its outcome goes into `rows`. */
async function one(sentAt: number) {
  const card = pick(Math.random() < Number(opt.hot) ? hotCards : cards);
  let kind: string;
  let r: Reply;
  if (Math.random() < Number(opt.payments)) {
    kind = "payment";
    r = await call("POST", `/accounts/${card.acctNbr}/payments`, { amount: randomInt(1, 20) }, token);
  } else {
    kind = "purchase";
    const badCvv = Math.random() < Number(opt["bad-cvv"]);
    r = await call("POST", "/transactions", {
      cardNbr: card.cardNbr,
      securityCode: badCvv ? String((Number(card.securityCode) + 1) % 1000).padStart(3, "0") : card.securityCode,
      expiry: card.expiry,
      merchant: "Load test",
      amount: (randomInt(100, 5000) / 100).toFixed(2),
    }, token);
  }
  const outcome =
    r.status === 0 ? "network error"
    : r.status >= 500 ? `error ${r.status}`
    : r.data?.status === "declined" ? `declined: ${r.data.declineReason}`
    : r.status === 201 ? "approved"
    : `rejected ${r.status}`; // e.g. a payment larger than the balance (409)
  rows.push({ t_ms: Math.round(sentAt), kind, status: r.status, latency_ms: Math.round(r.ms * 10) / 10, outcome });
}

console.log(`Sending ${rate}/s for ${seconds} s to ${cards.length} cards (hot ${opt.hot}, label ${opt.label})…`);
const start = performance.now();
let sent = 0;
while (performance.now() - start < seconds * 1000) {
  // Send whatever is due by now, then wait a little.
  const due = Math.floor(((performance.now() - start) / 1000) * rate);
  for (; sent < due; sent++) inFlight.push(one(performance.now() - start));
  await sleep(5);
}
await Promise.all(inFlight);
const elapsed = (performance.now() - start) / 1000;

const latencies = rows.map((r) => r.latency_ms as number);
const count = (test: (o: string) => boolean) => rows.filter((r) => test(r.outcome as string)).length;
const summary = {
  label: opt.label,
  when: new Date().toISOString(),
  seconds,
  target_rate: rate,
  hot: opt.hot,
  requests: rows.length,
  throughput_per_s: Math.round((rows.length / elapsed) * 10) / 10,
  p50_ms: percentile(latencies, 0.5),
  p95_ms: percentile(latencies, 0.95),
  p99_ms: percentile(latencies, 0.99),
  max_ms: percentile(latencies, 1),
  approved: count((o) => o === "approved"),
  declined: count((o) => o.startsWith("declined")),
  rejected: count((o) => o.startsWith("rejected")),
  errors: count((o) => o.startsWith("error") || o === "network error"),
};
writeCsv(`load-${opt.label}.csv`, rows);
appendCsv("summary.csv", summary);

console.table(summary);
const reasons = Object.groupBy(rows, (r) => r.outcome as string);
console.log("Outcomes:", Object.fromEntries(Object.entries(reasons).map(([o, list]) => [o, list!.length])));
console.log(`Wrote ${OUT}load-${opt.label}.csv and added a row to ${OUT}summary.csv`);
