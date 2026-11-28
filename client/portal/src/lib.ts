/** Small helpers shared by the pages: formatting and React hooks. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { getSession, subscribe } from "./api";

// ---------- formatting (display only; the server does all money math) ----------

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const date = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" });
const time = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "1500.00" → "$1,500.00" */
export const money = (amount: string) => usd.format(Number(amount));
export const shortDate = (iso: string) => date.format(new Date(iso));
export const dateTime = (iso: string) => time.format(new Date(iso));
export const fullName = (c: { firstName: string; middleName: string | null; lastName: string }) =>
  [c.firstName, c.middleName, c.lastName].filter(Boolean).join(" ");
export const regionLabel = (region: string) => region[0]!.toUpperCase() + region.slice(1); // "west" → "West"

// ---------- hooks ----------

/** The logged-in user, or null. Re-renders when they log in or out. */
export const useSession = () => useSyncExternalStore(subscribe, getSession);

/**
 * Loads data with `load()` whenever `deps` change. Answers to an older request that
 * arrive late are ignored. `setData` replaces the data locally, e.g. with a PATCH result.
 */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(undefined);
    load()
      .then((d) => current && setData(d))
      .catch((e) => current && setError(e))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [...deps, reloads]); // eslint-disable-line react-hooks/exhaustive-deps

  return { data, error, loading, setData, reload: () => setReloads((n) => n + 1) };
}

/** `value`, but only after it has stopped changing for `ms` (used for search-as-you-type). */
export function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
