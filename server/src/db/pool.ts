import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import type { Config } from "../config.js";
import { UnavailableError } from "../errors.js";

/** Minimal client surface used by the transaction runner (a pg.PoolClient satisfies it). */
export interface DbClient {
  query(text: string, params?: readonly unknown[]): Promise<{ rows: unknown[] }>;
  release(err?: Error | boolean): void;
}

/** A per-node pool (a pg.Pool satisfies it). */
export interface NodePool {
  connect(): Promise<DbClient>;
  end(): Promise<void>;
}

/** A borrowed connection plus a way to report that its node misbehaved. */
export interface Lease {
  readonly node: string;
  readonly client: DbClient;
  release(err?: Error): void;
  markNodeFailed(err: unknown): void;
}

export interface ConnectionSource {
  acquire(): Promise<Lease>;
}

export interface NodeStatus {
  node: string;
  healthy: boolean;
  lastError: string | null;
  lastCheckedAt: string | null;
}

interface NodeEntry {
  name: string;
  pool: NodePool;
  /** Epoch ms until which this node is skipped in favour of healthy ones. 0 = healthy. */
  downUntil: number;
  lastError: string | null;
  lastCheckedAt: number | null;
}

export interface ClusterPoolOptions {
  nodes: ReadonlyArray<{ host: string; port: number }>;
  poolFactory: (node: { host: string; port: number }) => NodePool;
  cooldownMs: number;
  now?: () => number;
}

/**
 * Fault-tolerance layer between the server and the cluster.
 *
 * Keeps one connection pool per CockroachDB node and spreads new connections across
 * nodes round-robin. When a node refuses or drops connections it is put in a cooldown
 * and skipped, so requests keep flowing through the surviving nodes while the cluster
 * re-elects leaseholders. Any node can serve any query (CockroachDB forwards to the
 * leaseholder), so failing over is always safe.
 *
 * Region-aware routing (sending a request to its fragment's home node) is part of the
 * later query-optimization work and will plug in here.
 */
export class ClusterPool implements ConnectionSource {
  private readonly nodes: NodeEntry[];
  private readonly now: () => number;
  private cursor = 0;
  private healthTimer: NodeJS.Timeout | undefined;

  constructor(private readonly opts: ClusterPoolOptions) {
    if (opts.nodes.length === 0) throw new Error("ClusterPool needs at least one node");
    this.now = opts.now ?? Date.now;
    this.nodes = opts.nodes.map((n) => ({
      name: `${n.host}:${n.port}`,
      pool: opts.poolFactory(n),
      downUntil: 0,
      lastError: null,
      lastCheckedAt: null,
    }));
  }

  static fromConfig(cfg: Config): ClusterPool {
    const ssl = cfg.DB_CERTS_DIR ? loadTls(cfg.DB_CERTS_DIR, cfg.DB_USER) : false;
    return new ClusterPool({
      nodes: cfg.DB_NODES,
      cooldownMs: cfg.DB_NODE_COOLDOWN_MS,
      poolFactory: ({ host, port }) => {
        const pool = new pg.Pool({
          host,
          port,
          database: cfg.DB_NAME,
          user: cfg.DB_USER,
          password: cfg.DB_PASSWORD,
          ssl,
          max: cfg.DB_POOL_SIZE_PER_NODE,
          // Fail fast on a dead node so failover kicks in quickly.
          connectionTimeoutMillis: 3000,
          // A node that dies mid-query can leave a socket hanging; bound every query.
          query_timeout: 15000,
          keepAlive: true,
          application_name: "cse512-server",
        });
        // Idle clients whose node dies emit 'error'; without a listener that crashes Node.
        pool.on("error", () => {});
        return pool;
      },
    });
  }

  async acquire(): Promise<Lease> {
    const now = this.now();
    const start = this.cursor++ % this.nodes.length;
    const rotated = [...this.nodes.slice(start), ...this.nodes.slice(0, start)];
    // Healthy nodes first; nodes in cooldown are still tried as a last resort.
    const candidates = [
      ...rotated.filter((n) => n.downUntil <= now),
      ...rotated.filter((n) => n.downUntil > now),
    ];

    const failures: string[] = [];
    for (const node of candidates) {
      try {
        const client = await node.pool.connect();
        this.markUp(node);
        return this.lease(node, client);
      } catch (err) {
        this.markDown(node, err);
        failures.push(`${node.name}: ${errorMessage(err)}`);
      }
    }
    throw new UnavailableError(`No CockroachDB node reachable (${failures.join("; ")})`);
  }

  status(): NodeStatus[] {
    const now = this.now();
    return this.nodes.map((n) => ({
      node: n.name,
      healthy: n.downUntil <= now,
      lastError: n.lastError,
      lastCheckedAt: n.lastCheckedAt === null ? null : new Date(n.lastCheckedAt).toISOString(),
    }));
  }

  /** Periodically pings every node so a recovered node rejoins rotation without waiting for traffic. */
  startHealthChecks(intervalMs: number): void {
    this.stopHealthChecks();
    this.healthTimer = setInterval(() => void this.checkAll(), intervalMs);
    this.healthTimer.unref();
  }

  stopHealthChecks(): void {
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.healthTimer = undefined;
  }

  async checkAll(): Promise<void> {
    await Promise.all(
      this.nodes.map(async (node) => {
        let client: DbClient | undefined;
        try {
          client = await node.pool.connect();
          await client.query("SELECT 1");
          client.release();
          this.markUp(node);
        } catch (err) {
          client?.release(err instanceof Error ? err : true);
          this.markDown(node, err);
        }
      }),
    );
  }

  async close(): Promise<void> {
    this.stopHealthChecks();
    await Promise.allSettled(this.nodes.map((n) => n.pool.end()));
  }

  private lease(node: NodeEntry, client: DbClient): Lease {
    let released = false;
    return {
      node: node.name,
      client,
      release: (err?: Error) => {
        if (released) return;
        released = true;
        // Passing an error makes pg destroy the connection instead of reusing it.
        client.release(err);
      },
      markNodeFailed: (err: unknown) => this.markDown(node, err),
    };
  }

  private markUp(node: NodeEntry): void {
    node.downUntil = 0;
    node.lastError = null;
    node.lastCheckedAt = this.now();
  }

  private markDown(node: NodeEntry, err: unknown): void {
    node.downUntil = this.now() + this.opts.cooldownMs;
    node.lastError = errorMessage(err);
    node.lastCheckedAt = this.now();
  }
}

function loadTls(certsDir: string, user: string): pg.ConnectionConfig["ssl"] {
  const read = (file: string) => fs.readFileSync(path.join(certsDir, file), "utf8");
  return {
    ca: read("ca.crt"),
    cert: read(`client.${user}.crt`),
    key: read(`client.${user}.key`),
    rejectUnauthorized: true,
  };
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
