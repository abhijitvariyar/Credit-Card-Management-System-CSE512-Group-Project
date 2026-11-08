/**
 * Money helpers. CockroachDB DECIMAL values arrive from `pg` as strings; doing math on
 * JS floats would introduce rounding errors, so amounts are converted to integer cents
 * (BigInt) for arithmetic and formatted back to "123.45" strings for SQL and JSON.
 */
export type Cents = bigint;

const MONEY_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

export function toCents(value: string | number): Cents {
  const text = typeof value === "number" ? value.toFixed(2) : value.trim();
  const m = MONEY_RE.exec(text);
  if (!m) throw new Error(`Invalid money amount: "${value}"`);
  const [, sign, whole, frac = ""] = m;
  const cents = BigInt(whole!) * 100n + BigInt(frac.padEnd(2, "0"));
  return sign ? -cents : cents;
}

export function fromCents(cents: Cents): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

/** Open-to-buy is the remaining credit: limit minus current balance. */
export function openToBuy(creditLimit: string, balance: string): string {
  return fromCents(toCents(creditLimit) - toCents(balance));
}

export function isZero(amount: string): boolean {
  return toCents(amount) === 0n;
}
