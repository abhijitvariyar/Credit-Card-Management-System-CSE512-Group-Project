/** The only database surface repositories see: run a parameterized statement, get rows. */
export interface Sql {
  query<R = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<R[]>;
}

/** Runs a function inside a single serializable transaction (retrying it if needed). */
export interface TxRunner {
  tx<T>(fn: (q: Sql) => Promise<T>): Promise<T>;
}

/**
 * Builds the `SET a = $n, b = $n+1` part of an UPDATE from a patch object.
 * Only keys present in `columns` are allowed, so callers can't inject column names.
 */
export function buildSet(
  patch: Record<string, unknown>,
  columns: Readonly<Record<string, string>>,
  firstParam = 1,
): { clause: string; values: unknown[] } {
  const parts: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const column = columns[key];
    if (!column) throw new Error(`Unknown column for key "${key}"`);
    values.push(value);
    parts.push(`${column} = $${firstParam + values.length - 1}`);
  }
  return { clause: parts.join(", "), values };
}
