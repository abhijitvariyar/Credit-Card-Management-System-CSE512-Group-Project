import { getSession, setSession } from "./session";
import type { Account, Customer, CustomerInput, CustomerPage, FieldIssue, Role, Session } from "./types";

const BASE = "/api";

/** Error from the API: { error: { code, message, details? } }. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: FieldIssue[],
  ) {
    super(message);
  }

  /** Field-level validation messages keyed by field path, for forms. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details ?? []) if (d.path && !out[d.path]) out[d.path] = d.message;
    return out;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const session = getSession();
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (session) headers.Authorization = `Bearer ${session.token}`;

  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach the server. Is it running?");
  }

  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: FieldIssue[] } } | null)?.error;
    // An expired or revoked token: drop the session so the app returns to login.
    if (res.status === 401 && session) setSession(null);
    throw new ApiError(
      res.status,
      err?.code ?? "HTTP_ERROR",
      err?.message ?? `Request failed (${res.status})`,
      Array.isArray(err?.details) ? err.details : undefined,
    );
  }
  return data as T;
}

/** Turns form strings into the API's shape: blank optional fields become null. */
function toCustomerBody(input: Partial<CustomerInput>) {
  const body: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    body[k] = typeof v === "string" && v.trim() === "" ? null : (v as string | null);
  }
  return body;
}

export const api = {
  async login(username: string, password: string): Promise<Session> {
    const r = await request<{ token: string; role: Role; custNbr: string | null }>("POST", "/auth/login", {
      username,
      password,
    });
    return { ...r, username: username.trim().toLowerCase() };
  },

  searchCustomers(q: string, limit: number, offset: number) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (q.trim()) params.set("q", q.trim());
    return request<CustomerPage>("GET", `/customers?${params}`);
  },
  getCustomer: (custNbr: string) => request<Customer>("GET", `/customers/${custNbr}`),
  createCustomer: (input: CustomerInput, login?: { username: string; password: string }) =>
    request<Customer>("POST", "/customers", { ...toCustomerBody(input), ...(login ? { login } : {}) }),
  updateCustomer: (custNbr: string, patch: Partial<CustomerInput>) =>
    request<Customer>("PATCH", `/customers/${custNbr}`, toCustomerBody(patch)),
  deleteCustomer: (custNbr: string) =>
    request<{ custNbr: string; deletedAccounts: number; deletedCards: number }>("DELETE", `/customers/${custNbr}`),

  listAccounts: (custNbr: string) => request<Account[]>("GET", `/customers/${custNbr}/accounts`),
  openAccount: (custNbr: string, creditLimit: string) =>
    request<Account>("POST", `/customers/${custNbr}/accounts`, { creditLimit }),
  updateAccount: (
    acctNbr: string,
    patch: { creditLimit?: string; blockCode1?: string | null; blockCode2?: string | null },
  ) => request<Account>("PATCH", `/accounts/${acctNbr}`, patch),
  closeAccount: (acctNbr: string) =>
    request<{ acctNbr: string; deletedCards: number }>("DELETE", `/accounts/${acctNbr}`),
};
