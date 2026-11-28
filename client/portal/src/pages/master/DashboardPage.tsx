/**
 * Cluster dashboard (master only). Polls GET /metrics every 2 s and keeps the last 5 minutes
 * of throughput and latency in the browser for the two charts.
 */
import { useEffect, useState } from "react";
import { api, type Metrics } from "../../api";
import { Alert, Spinner } from "../../components/ui";
import { dateTime } from "../../lib";

const POLL_MS = 2000;
const HISTORY_MS = 5 * 60_000;

type Point = { t: number; rps: number; p95: number };

export default function DashboardPage() {
  const [m, setM] = useState<Metrics>();
  const [history, setHistory] = useState<Point[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const next = await api.metrics();
        if (stopped) return;
        setM(next);
        setError(undefined);
        const now = Date.now();
        setHistory((h) => [...h.filter((p) => p.t > now - HISTORY_MS), { t: now, rps: next.app.requestsPerSec, p95: next.app.p95Ms }]);
      } catch (err) {
        if (!stopped) setError(`Can't load metrics: ${(err as Error).message}`); // keep showing the last data
      }
    }
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  if (!m) return error ? <Alert>{error}</Alert> : <Spinner />;
  const { app, acks, cluster } = m;

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Cluster dashboard</h1>
          <p className="muted">{m.time ? `Updated ${dateTime(m.time)}, every 2 seconds` : "Waiting for the first check…"}</p>
        </div>
      </div>
      <Alert>{error}</Alert>

      <div className="stats">
        <Stat label="Nodes up" value={cluster ? `${cluster.nodesUp} / ${cluster.nodesTotal}` : "–"} bad={!!cluster && cluster.nodesUp < cluster.nodesTotal} />
        <Stat label="Under-replicated ranges" value={cluster?.underReplicated ?? "–"} bad={!!cluster?.underReplicated} />
        <Stat label="Unavailable ranges" value={cluster?.unavailable ?? "–"} bad={!!cluster?.unavailable} />
        <Stat label="Requests / s" value={app.requestsPerSec} />
        <Stat label="Latency p95" value={`${app.p95Ms} ms`} note={`p50 ${app.p50Ms} ms · p99 ${app.p99Ms} ms`} />
        <Stat label="Server errors (5xx)" value={`${(app.errorRate * 100).toFixed(1)}%`} bad={app.errorRate > 0} />
      </div>

      <div className="card">
        <h2>Nodes</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Node</th>
                <th scope="col">Status</th>
                <th scope="col" className="num">Replicas</th>
                <th scope="col" className="num">Leaseholders</th>
                <th scope="col" className="num">Queries / s</th>
                <th scope="col" className="num hide-sm">CPU</th>
                <th scope="col" className="hide-sm">Last error</th>
              </tr>
            </thead>
            <tbody>
              {m.nodes.map((n) => (
                <tr key={n.node}>
                  <td className="mono">{n.node}</td>
                  <td>
                    {n.healthy ? <span className="badge badge-active">✓ Up</span> : <span className="badge badge-blocked">✕ Down</span>}
                  </td>
                  <td className="num">{n.metrics?.replicas ?? "–"}</td>
                  <td className="num">{n.metrics?.leaseholders ?? "–"}</td>
                  <td className="num">{n.metrics?.queriesPerSec ?? "–"}</td>
                  <td className="num hide-sm">{n.metrics?.cpuPercent != null ? `${n.metrics.cpuPercent}%` : "–"}</td>
                  <td className="hide-sm muted">{n.lastError ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="columns">
        <div className="card">
          <h2>Requests per second</h2>
          <LineChart points={history.map((p) => ({ t: p.t, v: p.rps }))} unit="req/s" />
        </div>
        <div className="card">
          <h2>p95 latency (ms)</h2>
          <LineChart points={history.map((p) => ({ t: p.t, v: p.p95 }))} unit="ms" />
        </div>
      </div>

      <div className="card">
        <h2>Write acknowledgements</h2>
        <p className="muted">
          FULL: every node was up when the write committed. PARTIAL: a node was down, so a replica may have missed it.
          RECONCILED: that node is back and no range is missing a replica.
        </p>
        {acks ? (
          <>
            <div className="stats">
              <Stat label="Full" value={acks.full} />
              <Stat label="Partial (waiting)" value={acks.partial} bad={acks.partial > 0} />
              <Stat label="Reconciled" value={acks.reconciled} />
              <Stat label="Not saved yet" value={acks.buffered} />
            </div>
            {acks.recent.length > 0 && (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Written</th>
                      <th scope="col">Operation</th>
                      <th scope="col">Customer</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="hide-sm">Nodes down</th>
                      <th scope="col" className="hide-sm">Reconciled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {acks.recent.map((a, i) => (
                      <tr key={i}>
                        <td className="nowrap">{dateTime(a.ts)}</td>
                        <td>{a.operation}</td>
                        <td className="mono">{a.custNbr}</td>
                        <td>
                          {a.status === "RECONCILED" ? (
                            <span className="badge badge-active">✓ Reconciled</span>
                          ) : (
                            <span className="badge badge-warn">! Partial</span>
                          )}
                        </td>
                        <td className="mono hide-sm">{a.nodesDown}</td>
                        <td className="nowrap hide-sm">{a.reconciledAt ? dateTime(a.reconciledAt) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <p className="muted">The log can't be read right now (the database may be unavailable).</p>
        )}
      </div>

      <div className="card">
        <h2>Since the server started</h2>
        <div className="stats">
          <Stat label="Purchases approved" value={app.purchases.approved} />
          <Stat label="Purchases declined" value={app.purchases.declined} />
          <Stat label="Transaction retries (40001)" value={app.retries} />
          <Stat label="Node failovers" value={app.failovers} />
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, bad, note }: { label: string; value: string | number; bad?: boolean; note?: string }) {
  return (
    <div className={`stat${bad ? " stat-bad" : ""}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {bad && <span aria-label="Problem">! </span>}
        {value}
      </span>
      {note && <span className="stat-label">{note}</span>}
    </div>
  );
}

/** One series over the last 5 minutes. Hover a point for its time and value. */
function LineChart({ points, unit }: { points: { t: number; v: number }[]; unit: string }) {
  const W = 600;
  const H = 140;
  const now = points.at(-1)?.t ?? Date.now();
  const max = Math.max(1, ...points.map((p) => p.v)) * 1.1;
  const x = (t: number) => W - ((now - t) / HISTORY_MS) * W;
  const y = (v: number) => H - (v / max) * H;
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const step = (POLL_MS / HISTORY_MS) * W;

  return (
    <figure className="chart">
      <span className="chart-max">{(max / 1.1).toFixed(1)} {unit}</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${unit} over the last 5 minutes`}>
        <line x1="0" y1={H} x2={W} y2={H} className="chart-axis" vectorEffect="non-scaling-stroke" />
        <path d={line} className="chart-line" vectorEffect="non-scaling-stroke" />
        {points.map((p) => (
          <rect key={p.t} x={x(p.t) - step / 2} y="0" width={step} height={H} className="chart-hit">
            <title>{`${new Date(p.t).toLocaleTimeString()}: ${p.v} ${unit}`}</title>
          </rect>
        ))}
      </svg>
      <figcaption className="chart-axis-labels">
        <span>5 min ago</span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}
