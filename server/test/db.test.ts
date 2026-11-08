import { describe, expect, it, vi } from "vitest";
import { ClusterPool, type ConnectionSource, type DbClient, type Lease, type NodePool } from "../src/db/pool.js";
import { Db, isConnectionError, isRetryable } from "../src/db/tx.js";
import { UnavailableError } from "../src/errors.js";

const pgError = (code: string, message = `pg error ${code}`) => Object.assign(new Error(message), { code });

/** A fake connection that records statements and can fail on a chosen one. */
function fakeClient(failOn?: { sql: string | RegExp; error: Error }) {
  const statements: string[] = [];
  const released: Array<Error | boolean | undefined> = [];
  const client: DbClient = {
    async query(text) {
      statements.push(text);
      const matches = failOn && (typeof failOn.sql === "string" ? text === failOn.sql : failOn.sql.test(text));
      if (matches) throw failOn.error;
      return { rows: [{ ok: 1 }] };
    },
    release(err) {
      released.push(err);
    },
  };
  return { client, statements, released };
}

/** A ConnectionSource handing out the given clients in order. */
function sourceOf(clients: DbClient[]) {
  const failedNodes: unknown[] = [];
  let i = 0;
  const source: ConnectionSource = {
    async acquire(): Promise<Lease> {
      const client = clients[i++];
      if (!client) throw new Error("test ran out of fake clients");
      return {
        node: `n${i}`,
        client,
        release: (err) => client.release(err),
        markNodeFailed: (err) => failedNodes.push(err),
      };
    },
  };
  return { source, failedNodes, acquired: () => i };
}

const noSleep = { sleep: async () => {} };

describe("error classification", () => {
  it("40001 and 'restart transaction' are retryable", () => {
    expect(isRetryable(pgError("40001"))).toBe(true);
    expect(isRetryable(new Error("TransactionRetryWithProtoRefreshError: restart transaction"))).toBe(true);
    expect(isRetryable(pgError("23505"))).toBe(false);
  });

  it("recognizes lost connections", () => {
    expect(isConnectionError(pgError("ECONNREFUSED"))).toBe(true);
    expect(isConnectionError(pgError("57P01"))).toBe(true);
    expect(isConnectionError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isConnectionError(pgError("23505"))).toBe(false);
  });
});

describe("Db.tx", () => {
  it("wraps the work in a SERIALIZABLE transaction and commits", async () => {
    const c = fakeClient();
    const db = new Db(sourceOf([c.client]).source, { maxRetries: 3, ...noSleep });

    const result = await db.tx(async (q) => q.query("SELECT 1"));

    expect(result).toEqual([{ ok: 1 }]);
    expect(c.statements).toEqual(["BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE", "SELECT 1", "COMMIT"]);
    expect(c.released).toEqual([undefined]);
  });

  it("re-runs the whole transaction after a 40001 serialization failure", async () => {
    const first = fakeClient({ sql: "COMMIT", error: pgError("40001") });
    const second = fakeClient();
    const db = new Db(sourceOf([first.client, second.client]).source, { maxRetries: 3, ...noSleep });
    const fn = vi.fn(async () => "done");

    await expect(db.tx(fn)).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(first.statements.at(-1)).toBe("ROLLBACK");
    expect(second.statements.at(-1)).toBe("COMMIT");
  });

  it("gives up with 503 after maxRetries", async () => {
    const clients = [0, 1, 2].map(() => fakeClient({ sql: "COMMIT", error: pgError("40001") }).client);
    const db = new Db(sourceOf(clients).source, { maxRetries: 2, ...noSleep });

    await expect(db.tx(async () => 1)).rejects.toBeInstanceOf(UnavailableError);
  });

  it("does not retry business errors; rolls back and rethrows", async () => {
    const c = fakeClient();
    const s = sourceOf([c.client]);
    const db = new Db(s.source, { maxRetries: 3, ...noSleep });
    const boom = new Error("rule violated");

    await expect(db.tx(async () => Promise.reject(boom))).rejects.toBe(boom);
    expect(c.statements.at(-1)).toBe("ROLLBACK");
    expect(s.acquired()).toBe(1);
  });

  it("fails over to another node when the connection drops before COMMIT", async () => {
    const dead = fakeClient({ sql: "SELECT 1", error: pgError("ECONNRESET") });
    const alive = fakeClient();
    const s = sourceOf([dead.client, alive.client]);
    const db = new Db(s.source, { maxRetries: 3, ...noSleep });

    await expect(db.tx((q) => q.query("SELECT 1"))).resolves.toEqual([{ ok: 1 }]);
    expect(s.failedNodes).toHaveLength(1);
    // The broken connection is destroyed, not returned to the pool.
    expect(dead.released[0]).toBeInstanceOf(Error);
    expect(dead.statements).not.toContain("ROLLBACK");
  });

  it("does NOT retry when the connection drops during COMMIT (outcome unknown)", async () => {
    const c = fakeClient({ sql: "COMMIT", error: new Error("Connection terminated unexpectedly") });
    const s = sourceOf([c.client, fakeClient().client]);
    const db = new Db(s.source, { maxRetries: 3, ...noSleep });

    await expect(db.tx(async () => 1)).rejects.toThrow(/may or may not have been applied/);
    expect(s.acquired()).toBe(1);
  });

  it("treats 40003 (statement completion unknown) as ambiguous", async () => {
    const c = fakeClient({ sql: "COMMIT", error: pgError("40003") });
    const db = new Db(sourceOf([c.client]).source, { maxRetries: 3, ...noSleep });

    await expect(db.tx(async () => 1)).rejects.toBeInstanceOf(UnavailableError);
  });
});

describe("ClusterPool", () => {
  type Behaviour = "up" | "down";

  function cluster(behaviours: Behaviour[], now = { t: 0 }) {
    const state = [...behaviours];
    const connects = state.map(() => 0);
    const pool = new ClusterPool({
      nodes: state.map((_, i) => ({ host: `node${i + 1}`, port: 26257 })),
      cooldownMs: 1000,
      now: () => now.t,
      poolFactory: ({ host }) => {
        const idx = Number(host.replace("node", "")) - 1;
        const nodePool: NodePool = {
          async connect() {
            connects[idx]!++;
            if (state[idx] === "down") throw pgError("ECONNREFUSED", `connect ECONNREFUSED ${host}`);
            return fakeClient().client;
          },
          async end() {},
        };
        return nodePool;
      },
    });
    return { pool, state, connects, now };
  }

  it("spreads connections round-robin across healthy nodes", async () => {
    const { pool } = cluster(["up", "up", "up", "up"]);
    const nodes = [];
    for (let i = 0; i < 4; i++) nodes.push((await pool.acquire()).node);
    expect(nodes).toEqual(["node1:26257", "node2:26257", "node3:26257", "node4:26257"]);
  });

  it("skips a dead node and marks it unhealthy", async () => {
    const { pool } = cluster(["down", "up", "up", "up"]);
    const lease = await pool.acquire();

    expect(lease.node).toBe("node2:26257");
    const status = pool.status();
    expect(status[0]).toMatchObject({ node: "node1:26257", healthy: false });
    expect(status[0]!.lastError).toMatch(/ECONNREFUSED/);
    expect(status.slice(1).every((n) => n.healthy)).toBe(true);
  });

  it("doesn't retry a node during its cooldown while others are healthy", async () => {
    const { pool, connects } = cluster(["down", "up", "up", "up"]);
    for (let i = 0; i < 8; i++) await pool.acquire();
    expect(connects[0]).toBe(1);
  });

  it("brings a recovered node back after a health check", async () => {
    const { pool, state } = cluster(["down", "up", "up", "up"]);
    await pool.acquire();
    expect(pool.status()[0]!.healthy).toBe(false);

    state[0] = "up";
    await pool.checkAll();
    expect(pool.status()[0]!.healthy).toBe(true);
  });

  it("throws 503 listing every node when the whole cluster is unreachable", async () => {
    const { pool } = cluster(["down", "down", "down", "down"]);
    const err = await pool.acquire().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnavailableError);
    expect((err as Error).message).toMatch(/node1.*node2.*node3.*node4/);
  });
});
