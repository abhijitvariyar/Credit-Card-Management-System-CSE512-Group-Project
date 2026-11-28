/** Helpers shared by the scripts: calling the API, running work in parallel, and stats. */
import fs from "node:fs";

export const API = process.env.API_URL ?? "http://localhost:3000";
export const OUT = new URL("./out/", import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

export type Reply = { status: number; data: any; ms: number };

/** One API call. Network failures come back as status 0 instead of throwing. */
export async function call(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const start = performance.now();
  try {
    const res = await fetch(API + path, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, data, ms: performance.now() - start };
  } catch {
    return { status: 0, data: null, ms: performance.now() - start };
  }
}

/** Like call(), but stops the script when the answer isn't the expected status. */
export async function must(status: number, method: string, path: string, body?: unknown, token?: string) {
  const r = await call(method, path, body, token);
  if (r.status !== status) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export async function login(username = "admin", password = "admin-password"): Promise<string> {
  return (await must(200, "POST", "/auth/login", { username, password })).token;
}

/** Runs work(0) … work(count - 1), at most `limit` at a time, and returns the results in order. */
export async function inParallel<T>(count: number, limit: number, work: (i: number) => Promise<T>): Promise<T[]> {
  const results: T[] = new Array(count);
  let next = 0;
  const worker = async () => {
    while (next < count) {
      const i = next++;
      results[i] = await work(i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, count) }, worker));
  return results;
}

/** p-th percentile (0–1) of a list of numbers, rounded to 0.1. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! * 10) / 10;
}

/** Writes rows as CSV (header from the first row's keys). */
export function writeCsv(file: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const lines = [Object.keys(rows[0]!).join(","), ...rows.map((r) => Object.values(r).map(csvCell).join(","))];
  fs.writeFileSync(OUT + file, lines.join("\n") + "\n");
}

/** Adds one row to a CSV, writing the header first if the file is new. */
export function appendCsv(file: string, row: Record<string, unknown>) {
  const isNew = !fs.existsSync(OUT + file);
  fs.appendFileSync(OUT + file, (isNew ? Object.keys(row).join(",") + "\n" : "") + Object.values(row).map(csvCell).join(",") + "\n");
}

const csvCell = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const randomInt = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
/** "2029-11-30" → "11/29", as printed on the card. */
export const printedExpiry = (date: string) => `${date.slice(5, 7)}/${date.slice(2, 4)}`;
