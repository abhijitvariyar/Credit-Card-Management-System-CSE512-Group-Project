/**
 * Login and logout, plus the checks every other route uses.
 *
 * Two roles from the design: "admin" (bank staff) and "user" (a customer, who may only see
 * their own records). Passwords are stored in plain text and a login token is a random id
 * kept in memory: the app only runs on localhost, so code-level hardening is left out.
 * Restarting the server logs everyone out.
 */
import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { tx } from "./db.ts";
import { HttpError } from "./validate.ts";

export type User = { username: string; role: "admin" | "user"; custNbr: string | null };

/** token → logged-in user */
const sessions = new Map<string, User>();

const tokenOf = (req: Request) => (req.header("authorization") ?? "").replace(/^Bearer /i, "");

export const authRoutes = Router();

authRoutes.post("/auth/login", async (req, res) => {
  const username = String(req.body?.username ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const [row] = await tx((sql) =>
    sql("SELECT username, password, role, cust_nbr FROM app_users WHERE username = $1", [username]),
  );
  if (!row || row.password !== password) throw new HttpError(401, "Invalid username or password");

  const token = randomUUID();
  sessions.set(token, { username: row.username, role: row.role, custNbr: row.cust_nbr });
  res.json({ token, role: row.role, custNbr: row.cust_nbr });
});

authRoutes.post("/auth/logout", (req, res) => {
  sessions.delete(tokenOf(req));
  res.status(204).end();
});

/** Middleware: only lets logged-in requests through and remembers who made them. */
export function requireLogin(req: Request, res: Response, next: NextFunction) {
  const user = sessions.get(tokenOf(req));
  if (!user) throw new HttpError(401, "Please log in");
  res.locals.user = user;
  next();
}

/** Middleware: only lets admins through. Use after requireLogin. */
export function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  if (currentUser(res).role !== "admin") throw new HttpError(403, "Only admins can do this");
  next();
}

export const currentUser = (res: Response): User => res.locals.user;

/** Admins can see every customer; a user only themselves. */
export const canSee = (user: User, custNbr: string) => user.role === "admin" || user.custNbr === custNbr;
