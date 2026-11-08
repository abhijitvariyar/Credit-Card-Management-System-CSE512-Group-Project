import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { buildContainer } from "./container.js";

const cfg = loadConfig();
const { pool, services } = buildContainer(cfg);

pool.startHealthChecks(cfg.DB_HEALTHCHECK_INTERVAL_MS);
void pool.checkAll();

const app = createApp({ ...services, nodeStatus: () => pool.status() });
const server = app.listen(cfg.PORT, () => {
  const nodes = cfg.DB_NODES.map((n) => `${n.host}:${n.port}`).join(", ");
  console.log(`Server listening on :${cfg.PORT} (db nodes: ${nodes})`);
});

function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    void pool.close().then(() => process.exit(0));
  });
  // Don't hang forever on open keep-alive connections.
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
