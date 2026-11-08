import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { AppRoutes } from "../src/App";
import { setSession } from "../src/api/session";
import type { Session } from "../src/api/types";

type Handler = (init: RequestInit & { url: string }) => { status?: number; body?: unknown } | undefined;

/**
 * Replaces fetch with a router: each call is matched as "METHOD /path" (the /api prefix
 * stripped, query kept) against the given handlers. Returns the recorded calls.
 */
export function mockApi(routes: Record<string, Handler | { status?: number; body?: unknown }>) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const path = url.replace(/^\/api/, "");
      const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body });
      const key = `${method} ${path}`;
      const match =
        routes[key] ??
        Object.entries(routes).find(([k]) => k.endsWith("*") && key.startsWith(k.slice(0, -1)))?.[1];
      const result = typeof match === "function" ? match({ ...init, url }) : match;
      if (!result) return new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: `no mock for ${key}` } }), { status: 404 });
      return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
        status: result.status ?? 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return calls;
}

/** A syntactically valid JWT that expires in an hour (the signature isn't checked client-side). */
export function fakeToken(): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
  return `${b64({ alg: "HS256" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

export function signIn(role: Session["role"], custNbr: string | null = role === "user" ? "1001" : null) {
  setSession({ token: fakeToken(), role, custNbr, username: role === "admin" ? "admin" : "ada" });
}

export function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

export const ada = {
  custNbr: "1001",
  region: "west",
  firstName: "Ada",
  middleName: null,
  lastName: "Lovelace",
  primPhoneNo: "+1 480 555 0100",
  seconPhoneNo: null,
  email: "ada@example.com",
  addressLine1: "1 Analytical Way",
  addressLine2: null,
  addressLine3: null,
  city: "Tempe",
  state: "AZ",
  country: "US",
} as const;

export const adaAccount = {
  acctNbr: "2001",
  region: "west",
  custNbr: "1001",
  dateCreated: "2026-11-01T10:00:00.000Z",
  dateModified: "2026-11-01T10:00:00.000Z",
  blockCode1: null,
  blockCode2: null,
  creditLimit: "5000.00",
  balance: "1250.00",
  openToBuy: "3750.00",
  transferToAccount: null,
} as const;
