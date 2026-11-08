import { UnavailableError } from "../errors.js";
import { errorMessage, type ConnectionSource, type DbClient } from "./pool.js";
import type { Sql, TxRunner } from "./sql.js";

/** CockroachDB/Postgres SQLSTATE: serialization failure — the txn was aborted and is safe to retry. */
const RETRY_SQLSTATE = "40001";
/** CockroachDB: "statement completion unknown" — a commit may or may not have applied. */
const AMBIGUOUS_SQLSTATE = "40003";

const CONNECTION_SQLSTATES = new Set(["08000", "08001", "08003", "08004", "08006", "57P01", "57P02", "57P03"]);
const CONNECTION_ERRNOS = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
]);
const CONNECTION_MESSAGE = /connection terminated|timeout exceeded when trying to connect|query read timeout/i;

function errorCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err && typeof err.code === "string"
    ? err.code
    : undefined;
}

export function isRetryable(err: unknown): boolean {
  return errorCode(err) === RETRY_SQLSTATE || /restart transaction/i.test(errorMessage(err));
}

export function isConnectionError(err: unknown): boolean {
  const code = errorCode(err);
  if (code && (CONNECTION_SQLSTATES.has(code) || CONNECTION_ERRNOS.has(code))) return true;
  return CONNECTION_MESSAGE.test(errorMessage(err));
}

export interface DbOptions {
  /** Extra attempts after the first one. */
  maxRetries: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Consistency layer: every unit of work runs as one SERIALIZABLE transaction.
 *
 * CockroachDB aborts a transaction with 40001 when committing it would break
 * serializability; the whole function is then re-run on a fresh connection with
 * exponential backoff. Lost connections before COMMIT are retried on another node.
 * A connection lost *during* COMMIT (or a 40003) is ambiguous — the write may have
 * landed — so it is surfaced as 503 instead of being blindly retried.
 *
 * `fn` may run more than once, so it must only have side effects through `q`.
 */
export class Db implements TxRunner {
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly baseDelayMs: number;

  constructor(
    private readonly source: ConnectionSource,
    private readonly opts: DbOptions,
  ) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.baseDelayMs = opts.baseDelayMs ?? 20;
  }

  async tx<T>(fn: (q: Sql) => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.opts.maxRetries; attempt++) {
      if (attempt > 0) await this.sleep(this.backoff(attempt));

      const lease = await this.source.acquire();
      let committing = false;
      try {
        await lease.client.query("BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE");
        const result = await fn(toSql(lease.client));
        committing = true;
        await lease.client.query("COMMIT");
        lease.release();
        return result;
      } catch (err) {
        lastError = err;
        const lostConnection = isConnectionError(err);
        if (lostConnection) {
          lease.markNodeFailed(err);
          lease.release(err instanceof Error ? err : new Error(String(err)));
        } else {
          await lease.client.query("ROLLBACK").catch(() => {});
          lease.release();
        }

        if (errorCode(err) === AMBIGUOUS_SQLSTATE || (lostConnection && committing)) {
          throw new UnavailableError(
            "Lost contact with the database while committing; the write may or may not have been applied. Re-read before retrying.",
          );
        }
        if (isRetryable(err) || lostConnection) continue;
        throw err;
      }
    }
    throw new UnavailableError(
      `Transaction did not commit after ${this.opts.maxRetries + 1} attempts: ${errorMessage(lastError)}`,
    );
  }

  private backoff(attempt: number): number {
    const exp = Math.min(this.baseDelayMs * 2 ** (attempt - 1), 1000);
    return exp + Math.floor(Math.random() * this.baseDelayMs);
  }
}

function toSql(client: DbClient): Sql {
  return {
    async query<R>(text: string, params?: readonly unknown[]) {
      const res = await client.query(text, params);
      return res.rows as R[];
    },
  };
}
