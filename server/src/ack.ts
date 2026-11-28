/**
 * Write acknowledgement (design: "write acknowledgement across all nodes").
 *
 * A commit in CockroachDB already means a majority of the range's replicas (Raft quorum) have
 * the write. On top of that, every committed write is logged in write_ack_log:
 *   FULL        every node was up when it committed, so all replicas have it;
 *   PARTIAL     some node was down, so a replica on it may be missing the write;
 *   RECONCILED  a PARTIAL write after every node is back and CockroachDB reports no
 *               under-replicated ranges: Raft has caught the replica up.
 * Writes never wait for a down node (that would stop all writes during an outage); the log is
 * the evidence of what happened and when it was repaired.
 *
 * Entries are buffered in memory and saved in one multi-row INSERT every 2 s (flushAcks), so
 * the log adds no round trip to the write itself.
 */
import { downNodes, serialize, tx, type Sql } from "./db.ts";

type Ack = { ts: Date; operation: string; custNbr: string; status: "FULL" | "PARTIAL"; nodesDown: string | null };
const pending: Ack[] = [];

/**
 * Runs a write for one customer: queued behind their earlier writes (serialize), as one
 * SERIALIZABLE transaction (tx), then logged as `operation`.
 */
export async function write<T>(custNbr: string, operation: string, work: (sql: Sql) => Promise<T>): Promise<T> {
  const result = await serialize(custNbr, () => tx(work));
  recordAck(operation, custNbr);
  return result;
}

/** Logs a committed write: FULL, or PARTIAL with the nodes that were down. */
export function recordAck(operation: string, custNbr: string) {
  const down = downNodes();
  pending.push({ ts: new Date(), operation, custNbr, status: down.length ? "PARTIAL" : "FULL", nodesDown: down.join(", ") || null });
}

/** Saves the buffered entries in one INSERT. If that fails they stay buffered for next time. */
export async function flushAcks() {
  if (pending.length === 0) return;
  const batch = pending.splice(0, 1000);
  const values = batch.map((_, i) => `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`);
  try {
    await tx((sql) =>
      sql(
        `INSERT INTO write_ack_log (ts, operation, cust_nbr, status, nodes_down) VALUES ${values.join(", ")}`,
        batch.flatMap((a) => [a.ts, a.operation, a.custNbr, a.status, a.nodesDown]),
      ),
    );
  } catch (err) {
    pending.unshift(...batch);
    throw err;
  }
}

/** Marks every PARTIAL entry RECONCILED. Call only when all nodes are up and fully replicated. */
export async function reconcile(): Promise<number> {
  const rows = await tx((sql) =>
    sql("UPDATE write_ack_log SET status = 'RECONCILED', reconciled_at = now() WHERE status = 'PARTIAL' RETURNING 1"),
  );
  return rows.length;
}

/** Counts per status, and the latest entries that weren't FULL. */
export async function ackSummary() {
  return tx(async (sql) => {
    const counts = await sql("SELECT status, count(*) AS n FROM write_ack_log GROUP BY status");
    const recent = await sql(
      `SELECT ts, operation, cust_nbr AS "custNbr", status, nodes_down AS "nodesDown", reconciled_at AS "reconciledAt"
         FROM write_ack_log WHERE status <> 'FULL' ORDER BY ts DESC LIMIT 10`,
    );
    const by = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])); // pg returns INT8 as a string
    return { full: by.FULL ?? 0, partial: by.PARTIAL ?? 0, reconciled: by.RECONCILED ?? 0, buffered: pending.length, recent };
  });
}
