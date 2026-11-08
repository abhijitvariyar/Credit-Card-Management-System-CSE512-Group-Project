import express, { type Express } from "express";
import { errorHandler, notFound } from "./api/error-handler.js";
import { buildRouter, type Services } from "./api/routes.js";
import type { NodeStatus } from "./db/pool.js";

export interface AppDeps extends Services {
  /** Per-node connection health, exposed on GET /health. */
  nodeStatus: () => NodeStatus[];
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  // Public liveness probe: 200 while at least one database node is reachable.
  app.get("/health", (_req, res) => {
    const nodes = deps.nodeStatus();
    const up = nodes.some((n) => n.healthy);
    res.status(up ? 200 : 503).json({ status: up ? "ok" : "degraded", nodes });
  });

  app.use(buildRouter(deps));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
