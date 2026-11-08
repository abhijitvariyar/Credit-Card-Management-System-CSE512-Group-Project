/**
 * Express server for the credit card system.
 *
 *   GET  /health                       per-node database status (public)
 *   POST /auth/login, /auth/logout     see auth.ts
 *   /customers…                        see customers.ts
 *   /customers/:id/accounts, /accounts… see accounts.ts
 *
 * Errors are sent as { error: { message, details? } } with the matching HTTP status.
 */
import express, { type NextFunction, type Request, type Response } from "express";
import { accountRoutes } from "./accounts.ts";
import { authRoutes, requireLogin } from "./auth.ts";
import { customerRoutes } from "./customers.ts";
import { nodeHealth } from "./db.ts";
import { HttpError } from "./validate.ts";

const app = express();
app.use(express.json());

app.get("/health", async (_req, res) => {
  const nodes = await nodeHealth();
  const up = nodes.some((n) => n.healthy);
  res.status(up ? 200 : 503).json({ status: up ? "ok" : "degraded", nodes });
});

app.use(authRoutes);
app.use(requireLogin); // every route below needs a logged-in user
app.use(customerRoutes);
app.use(accountRoutes);

app.use((req: Request) => {
  throw new HttpError(404, `Route ${req.method} ${req.path} not found`);
});

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { message: err.message, details: err.details } });
  } else if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { message: "Request body is not valid JSON" } });
  } else if (err?.code === "23505" || err?.code === "23503") {
    // Unique key already used, or a referenced row is missing / still in use.
    res.status(409).json({ error: { message: err.detail ?? err.message } });
  } else {
    console.error(err);
    res.status(500).json({ error: { message: "Internal server error" } });
  }
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`Server on http://localhost:${port} (db nodes: ${process.env.DB_NODES ?? "localhost:26257"})`));