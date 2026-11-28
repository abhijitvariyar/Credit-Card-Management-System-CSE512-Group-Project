/**
 * Consistency checker. Reads the whole database in one SERIALIZABLE transaction (a consistent
 * snapshot, so it can run while load.ts is running) and reports every account, card or
 * transaction that breaks a rule:
 *   - balance = approved purchases - approved payments (from trans_info)
 *   - open_to_buy = credit_limit - balance, and neither is negative
 *   - each customer's region matches their State; accounts, cards and transactions are in
 *     their customer's region (the fragmentation key is consistent)
 *
 *   node --env-file-if-exists=.env scripts/check.ts        exit code 1 if anything is wrong
 */
import { closeDb, tx } from "../src/db.ts";
import { regionForState } from "../src/regions.ts";

export async function checkConsistency() {
  return tx(async (sql) => {
    const money = await sql(`
      SELECT a.acct_nbr, a.credit_limit, a.balance, a.open_to_buy, COALESCE(h.net, 0) AS from_history
        FROM account_info a
        LEFT JOIN (SELECT acct_nbr, sum(CASE WHEN debit_flag THEN trans_amt ELSE -trans_amt END) AS net
                     FROM trans_info WHERE status = 'approved' GROUP BY acct_nbr) h ON h.acct_nbr = a.acct_nbr
       WHERE a.balance <> COALESCE(h.net, 0) OR a.open_to_buy <> a.credit_limit - a.balance
          OR a.open_to_buy < 0 OR a.balance < 0`);
    const regions = await sql(`
      SELECT 'account' AS kind, a.acct_nbr::STRING AS id, a.region, d.region AS expected
        FROM account_info a JOIN demo_info d ON d.cust_nbr = a.cust_nbr WHERE a.region <> d.region
      UNION ALL
      SELECT 'card', c.card_nbr, c.region, a.region FROM card_info c JOIN account_info a ON a.acct_nbr = c.acct_nbr WHERE c.region <> a.region
      UNION ALL
      SELECT 'transaction', t.transaction_id::STRING, t.region, a.region
        FROM trans_info t JOIN account_info a ON a.acct_nbr = t.acct_nbr WHERE t.region <> a.region`);
    const customers = await sql("SELECT cust_nbr, state, region FROM demo_info");
    const wrongState = customers.filter((c) => regionForState(c.state) !== c.region);
    const [counts] = await sql(`SELECT (SELECT count(*) FROM demo_info) AS customers, (SELECT count(*) FROM account_info) AS accounts,
                                       (SELECT count(*) FROM card_info) AS cards, (SELECT count(*) FROM trans_info) AS transactions`);

    const problems = [
      ...money.map((a) => `account ${a.acct_nbr}: limit ${a.credit_limit}, balance ${a.balance}, open-to-buy ${a.open_to_buy}, history says balance ${a.from_history}`),
      ...regions.map((r) => `${r.kind} ${r.id} is in region ${r.region} but belongs to ${r.expected}`),
      ...wrongState.map((c) => `customer ${c.cust_nbr} in ${c.state} is in region ${c.region}, expected ${regionForState(c.state)}`),
    ];
    return { counts, problems };
  });
}

if (import.meta.main) {
  const { counts, problems } = await checkConsistency();
  await closeDb();
  const checked = `${counts.customers} customers, ${counts.accounts} accounts, ${counts.cards} cards, ${counts.transactions} transactions`;
  if (problems.length === 0) {
    console.log(`Consistent: ${checked}`);
  } else {
    console.log(`${problems.length} problem(s) in ${checked}:`);
    for (const p of problems.slice(0, 50)) console.log("  " + p);
    process.exitCode = 1;
  }
}
