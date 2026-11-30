/**
 * Database access: one connection pool per CockroachDB node, transactions, and
 * server-side serialization.
 *
 * Design requirements covered here:
 * - Fault tolerance: if a node stops answering it is skipped for 30 s and the next node
 *   is used instead. Any node can serve any query (CockroachDB forwards it internally).
 * - Transaction serialization: every unit of work runs as one SERIALIZABLE transaction
 *   and is re-run when CockroachDB aborts it because of a conflict (error 40001).
 *   On top of that, serialize() queues writes for the same customer inside the server
 *   and runs them one at a time.
 */

import fs from "node:fs";
import pg from "pg";
import { HttpError } from "./validate.ts";

const COOLDOWN_MS = 30_000;
const MAX_ATTEMPTS = 5;

// ---------- one pool per node ----------

const user = process.env.DB_USER ?? "root";
const certs = process.env.DB_CERTS_DIR;
const useSSL = process.env.DB_SSL === "true";

const ssl = certs
  ? {
      ca: fs.readFileSync(`${certs}/ca.crt`, "utf8"),
      cert: fs.readFileSync(`${certs}/client.${user}.crt`, "utf8"),
      key: fs.readFileSync(`${certs}/client.${user}.key`, "utf8"),
    }
  : useSSL
    ? { rejectUnauthorized: true }
    : false;

/** Counters since the server started, shown on the dashboard. */

export const stats = { retries: 0, failovers: 0 };

// Each entry is host:sqlPort[:httpPort]; the HTTP port (default 8080) serves CockroachDB's metrics.

export const nodes = (process.env.DB_NODES ?? "localhost:26257").split(",").map((entry) => {
  const [host, port = "26257", httpPort = "8080"] = entry.trim().split(":");

  const pool = new pg.Pool({
    host,
    port: Number(port),
    database: process.env.DB_NAME ?? "bank",
    user,
    password: process.env.DB_PASSWORD || undefined,
    ssl,
    max: 10,
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
  });

  // A node dying drops its connections. Without these listeners a dropped connection is an
  // uncaught error that stops the server. With them, an idle connection is just replaced, and
  // one in use fails its next query, which tx() retries on another node.

  pool.on("error", () => {});
  pool.on("connect", (client) => client.on("error", () => {}));

  const httpUrl = `${certs || useSSL ? "https" : "http"}://${host}:${httpPort}`;

  return {
    address: `${host}:${port}`,
    httpUrl,
    pool,
    downUntil: 0,
    lastError: null as string | null,
  };
});

type Node = (typeof nodes)[number];

function markDown(node: Node, err: any) {
  node.downUntil = Date.now() + COOLDOWN_MS;
  node.lastError = err?.message || err?.code || String(err);
}

function isConnectionError(err: any): boolean {
  return (
    ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "EHOSTUNREACH", "57P01"].includes(err?.code) ||
    /connection terminated|timeout exceeded when trying to connect|query read timeout/i.test(err?.message ?? "")
  );
}

let nextNode = 0;

/** Connects to the next node in turn, skipping nodes that recently failed. */

async function connect() {
  const start = nextNode++ % nodes.length;
  const inTurn = [...nodes.slice(start), ...nodes.slice(0, start)];
  const healthy = inTurn.filter((n) => n.downUntil < Date.now());

  for (const node of healthy.length > 0 ? healthy : inTurn) {
    try {
      return { node, client: await node.pool.connect() };
    } catch (err) {
      markDown(node, err);
      stats.failovers++;
    }
  }

  throw new HttpError(503, "No database node is reachable");
}

/** Closes every pool, so a script can exit. */

export const closeDb = () => Promise.all(nodes.map((n) => n.pool.end()));

/** Nodes that failed their last check or connection (an empty list means all are up). */

export const downNodes = () =>
  nodes.filter((n) => n.downUntil !== 0).map((n) => n.address);

/** Checks every node with SELECT 1 (GET /health, and the monitor every 2 s). */

export async function nodeHealth() {
  return Promise.all(
    nodes.map(async (node) => {
      try {
        await node.pool.query("SELECT 1");
        node.downUntil = 0;
        node.lastError = null;
      } catch (err) {
        markDown(node, err);
      }

      return {
        node: node.address,
        healthy: node.downUntil === 0,
        lastError: node.lastError,
      };
    }),
  );
}

// ---------- transactions ----------

/** Runs one SQL statement inside the current transaction and returns its rows. */

export type Sql = (text: string, params?: unknown[]) => Promise<any[]>;

/**
 * Runs `work` as one SERIALIZABLE transaction. It is re-run from the start after a
 * conflict (40001) or a connection lost before COMMIT, so it must only change data
 * through `sql`. A connection lost *during* COMMIT means we can't know whether the
 * write was saved, so that becomes a 503 instead of a blind retry.
 */

export async function tx<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const { node, client } = await connect();
    let committing = false;

    try {
      await client.query("BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE");

      const result = await work(
        async (text, params) => (await client.query(text, params)).rows,
      );

      committing = true;

      await client.query("COMMIT");
      client.release();

      return result;
    } catch (err: any) {
      const lostConnection = isConnectionError(err);

      if (lostConnection) {
        markDown(node, err);
        client.release(true);
      } else {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }

      if (err?.code === "40003" || (lostConnection && committing)) {
        throw new HttpError(
          503,
          "Lost the database connection while saving; the change may or may not have been saved. Reload before trying again.",
        );
      }

      const retry = err?.code === "40001" || lostConnection;

      if (retry && attempt < MAX_ATTEMPTS) {
        stats.retries++;

        await new Promise((r) =>
          setTimeout(r, 20 * 2 ** attempt),
        );

        continue;
      }

      if (lostConnection) {
        throw new HttpError(503, "The database is unavailable");
      }

      throw err;
    }
  }
}

// ---------- server-side serialization ----------

const queues = new Map<string, Promise<unknown>>();

/**
 * Runs `work` after every earlier call with the same key has finished (first in, first out).
 * Calls with different keys run in parallel. We use the customer number as the key, so all
 * writes for one customer (profile, accounts, cards) happen one at a time.
 */

export function serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const result = previous.catch(() => {}).then(work);

  queues.set(key, result);

  result
    .finally(() => {
      if (queues.get(key) === result) queues.delete(key);
    })
    .catch(() => {});

  return result;
}
