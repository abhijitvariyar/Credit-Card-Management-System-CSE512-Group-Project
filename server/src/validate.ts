/**
 * Request checks and the HttpError the routes throw.
 * A failed check becomes a 400 with one message per field, which the portal shows
 * next to the matching form input.
 */

export type FieldError = { path: string; message: string };

export class HttpError extends Error {
  status: number;
  details?: FieldError[];
  constructor(status: number, message: string, details?: FieldError[]) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function fail(path: string, message: string): never {
  throw new HttpError(400, "Invalid request", [{ path, message }]);
}

export type Rule = { required?: boolean; max: number; test?: (value: string) => boolean; message?: string };

/**
 * Checks the fields of a request body against `rules` and returns the cleaned values.
 * Text is trimmed and blank optional fields become null.
 * With `partial` (for PATCH), fields missing from the body are skipped.
 */
export function checkFields(body: any, rules: Record<string, Rule>, partial = false) {
  const values: Record<string, string | null> = {};
  const errors: FieldError[] = [];
  for (const [field, rule] of Object.entries(rules)) {
    const raw = body?.[field];
    if (raw === undefined && partial) continue;
    const value = typeof raw === "string" ? raw.trim() : (raw ?? "");

    if (value === "") {
      if (rule.required) errors.push({ path: field, message: "is required" });
      else values[field] = null;
    } else if (typeof value !== "string" || value.length > rule.max) {
      errors.push({ path: field, message: `must be text of at most ${rule.max} characters` });
    } else if (rule.test && !rule.test(value)) {
      errors.push({ path: field, message: rule.message ?? "is not valid" });
    } else {
      values[field] = value;
    }
  }
  if (errors.length > 0) throw new HttpError(400, "Invalid request", errors);
  return values;
}

/** Accepts 1500, "1500" or "1500.5" and returns "1500.50". Credit limits are 0.01 to 1,000,000. */
export function checkMoney(value: unknown, path: string): string {
  const text = String(value ?? "").trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text) || Number(text) <= 0 || Number(text) > 1_000_000) {
    fail(path, "must be an amount between 0.01 and 1000000.00");
  }
  return Number(text).toFixed(2);
}

/** IDs are numbers in the database but travel as strings, e.g. "1042". */
export function checkId(value: unknown, path = "id"): string {
  const text = String(value ?? "");
  if (!/^\d{1,19}$/.test(text)) fail(path, "must be a numeric ID");
  return text;
}

/** Block codes (accounts and cards) are short text; blank or null clears the code. */
export function checkBlockCode(value: unknown, path: string): string | null {
  const code = value === null || value === undefined ? "" : String(value).trim();
  if (code.length > 10) fail(path, "must be at most 10 characters");
  return code || null;
}
