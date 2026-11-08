/**
 * Everything that talks to the server: the data shapes, the logged-in session,
 * and one function per API endpoint. Requests go to /api/*, which Vite forwards
 * to the Express server on port 3000.
 */

// ---------- data shapes (IDs and money are strings, dates are ISO strings) ----------

export type Role = "admin" | "user";
export type Session = { token: string; role: Role; custNbr: string | null; username: string };

export interface Customer {
  custNbr: string;
  region: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  primPhoneNo: string;
  seconPhoneNo: string | null;
  email: string;
  addressLine1: string;
  addressLine2: string | null;
  addressLine3: string | null;
  city: string;
  state: string;
  country: string;
}

/** The customer fields a form edits. */
export type CustomerInput = Omit<Customer, "custNbr" | "region" | "country">;

export interface Account {
  acctNbr: string;
  region: string;
  custNbr: string;
  dateCreated: string;
  dateModified: string;
  blockCode1: string | null;
  blockCode2: string | null;
  creditLimit: string;
  balance: string;
  openToBuy: string;
  transferToAccount: string | null;
}

// ---------- session (kept in sessionStorage: survives a reload, ends when the tab closes) ----------

let session: Session | null = JSON.parse(sessionStorage.getItem("session") ?? "null");
const listeners = new Set<() => void>();

export const getSession = () => session;

export function setSession(s: Session | null) {
  session = s;
  if (s) sessionStorage.setItem("session", JSON.stringify(s));
  else sessionStorage.removeItem("session");
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// ---------- requests ----------

/** An error answer from the server; `fields` holds per-field messages for forms. */
export class ApiError extends Error {
  status: number;
  fields: Record<string, string> = {};
  constructor(status: number, message: string, details: { path: string; message: string }[] = []) {
    super(message);
    this.status = status;
    for (const d of details) this.fields[d.path] ??= d.message;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (session) headers.Authorization = `Bearer ${session.token}`;

  const res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => {
    throw new ApiError(0, "Can't reach the server. Is it running?");
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && session) setSession(null); // logged out on the server: back to login
    throw new ApiError(res.status, data?.error?.message ?? `Request failed (${res.status})`, data?.error?.details);
  }
  return data;
}

/** Blank optional form fields are sent as null. */
const blanksToNull = (input: Partial<CustomerInput>) =>
  Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v === "" ? null : v]));

export const api = {
  async login(username: string, password: string): Promise<Session> {
    const r = await request<Omit<Session, "username">>("POST", "/auth/login", { username, password });
    return { ...r, username: username.trim().toLowerCase() };
  },
  logout: () => request<null>("POST", "/auth/logout"),

  searchCustomers: (q: string, limit: number, offset: number) =>
    request<{ items: Customer[]; hasMore: boolean }>(
      "GET",
      `/customers?${new URLSearchParams({ q: q.trim(), limit: String(limit), offset: String(offset) })}`,
    ),
  getCustomer: (custNbr: string) => request<Customer>("GET", `/customers/${custNbr}`),
  createCustomer: (input: CustomerInput, login?: { username: string; password: string }) =>
    request<Customer>("POST", "/customers", { ...blanksToNull(input), login }),
  updateCustomer: (custNbr: string, patch: Partial<CustomerInput>) =>
    request<Customer>("PATCH", `/customers/${custNbr}`, blanksToNull(patch)),
  deleteCustomer: (custNbr: string) => request<unknown>("DELETE", `/customers/${custNbr}`),

  listAccounts: (custNbr: string) => request<Account[]>("GET", `/customers/${custNbr}/accounts`),
  openAccount: (custNbr: string, creditLimit: string) =>
    request<Account>("POST", `/customers/${custNbr}/accounts`, { creditLimit }),
  updateAccount: (acctNbr: string, patch: { creditLimit?: string; blockCode1?: string | null; blockCode2?: string | null }) =>
    request<Account>("PATCH", `/accounts/${acctNbr}`, patch),
  closeAccount: (acctNbr: string) => request<unknown>("DELETE", `/accounts/${acctNbr}`),
};
