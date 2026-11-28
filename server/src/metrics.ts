/**
 * Monitoring for the cluster dashboard (master only).
 *
 * Every 2 s the monitor checks each node (SELECT 1), reads CockroachDB's own metrics from each
 * node's HTTP port (/_status/vars, no login needed), saves buffered write acks, and reconciles
 * PARTIAL acks once the cluster is whole again. GET /metrics only returns the latest snapshot,
 * so the dashboard keeps answering while the database is struggling.
 */
import http from "node:http";
import https from "node:https";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ackSummary, flushAcks, reconcile } from "./ack.ts";
import { requireRole } from "./auth.ts";
import { nodeHealth, nodes, stats } from "./db.ts";

const INTERVAL_MS = 2000;
const WINDOW_MS = 10_000; // throughput and latency are over the last 10 s

// ---------- request timing ----------

const recent: { t: number; ms: number; error: boolean }[] = [];
export const purchases = { approved: 0, declined: 0 };

/** Middleware: remembers how long each request took and whether it failed (5xx). */
export function timeRequests(_req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  res.on("finish", () => {
    recent.push({ t: Date.now(), ms: performance.now() - start, error: res.statusCode >= 500 });
  });
  next();
}

function appStats() {
  while (recent.length && recent[0]!.t < Date.now() - WINDOW_MS) recent.shift();
  const ms = recent.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p: number) => (ms.length ? Math.round(ms[Math.min(ms.length - 1, Math.floor(p * ms.length))]! * 10) / 10 : 0);
  return {
    requestsPerSec: Math.round((recent.length / (WINDOW_MS / 1000)) * 10) / 10,
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
    errorRate: recent.length ? recent.filter((r) => r.error).length / recent.length : 0,
    retries: stats.retries,
    failovers: stats.failovers,
    purchases,
  };
}

// ---------- the monitor ----------

let snapshot: any = { time: null, nodes: [], app: appStats(), acks: null };
const lastQueries = new Map<string, { count: number; t: number }>(); // for queries/s per node

/** Fetches a URL as text (accepting the cluster's self-signed certificate). */
function getText(url: string): Promise<string> {
  const options = { timeout: 1500, rejectUnauthorized: false };
  return new Promise((resolve, reject) => {
    const req = (url.startsWith("https") ? https : http).get(url, options, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve(body));
    });
    req.on("timeout", () => req.destroy(new Error("timeout"))).on("error", reject);
  });
}

/** Reads a node's Prometheus metrics and adds up the ones the dashboard shows. */
async function nodeMetrics(node: (typeof nodes)[number]) {
  const text = await getText(`${node.httpUrl}/_status/vars`);
  const sum: Record<string, number> = {};
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const name = line.slice(0, line.search(/[{ ]/));
    sum[name] = (sum[name] ?? 0) + Number(line.slice(line.lastIndexOf(" ") + 1));
  }
  const count = sum.sql_query_count ?? 0;
  const last = lastQueries.get(node.address);
  lastQueries.set(node.address, { count, t: Date.now() });
  return {
    liveNodes: sum.liveness_livenodes ?? null,
    replicas: sum.replicas ?? null,
    leaseholders: sum.replicas_leaseholders ?? null,
    underReplicated: sum.ranges_underreplicated ?? 0,
    unavailable: sum.ranges_unavailable ?? 0,
    queriesPerSec: last ? Math.round(((count - last.count) / (Date.now() - last.t)) * 10000) / 10 : null,
    cpuPercent: sum.sys_cpu_combined_percent_normalized != null ? Math.round(sum.sys_cpu_combined_percent_normalized * 1000) / 10 : null,
  };
}

let running = false;

async function poll() {
  if (running) return; // the last round is still waiting on a slow node
  running = true;
  try {
    const health = await nodeHealth();
    const metrics = await Promise.all(nodes.map((n) => nodeMetrics(n).catch(() => null)));
    const allUp = health.every((h) => h.healthy);
    const underReplicated = metrics.reduce((s, m) => s + (m?.underReplicated ?? 0), 0);
    const unavailable = metrics.reduce((s, m) => s + (m?.unavailable ?? 0), 0);
    const metricsComplete = metrics.every((m) => m !== null);

    let acks = snapshot.acks;
    try {
      await flushAcks();
      // Raft has caught up once every node is back and no range is missing a replica.
      if (allUp && metricsComplete && underReplicated === 0 && unavailable === 0) await reconcile();
      acks = await ackSummary();
    } catch {
      // The database is struggling; keep showing the last counts.
    }

    snapshot = {
      time: new Date().toISOString(),
      nodes: health.map((h, i) => ({ ...h, metrics: metrics[i] })),
      cluster: { nodesUp: health.filter((h) => h.healthy).length, nodesTotal: nodes.length, underReplicated, unavailable },
      app: appStats(),
      acks,
    };
  } finally {
    running = false;
  }
}

export function startMonitor() {
  poll();
  setInterval(poll, INTERVAL_MS).unref();
}

// ---------- route ----------

export const metricRoutes = Router();

metricRoutes.get("/metrics", requireRole("master"), (_req, res) => {
  res.json({ ...snapshot, app: appStats() }); // request stats are always current
});
