const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const date = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" });

/** "1500.00" → "$1,500.00". Display only; never do arithmetic on the result. */
export function money(amount: string): string {
  const n = Number(amount);
  return Number.isFinite(n) ? usd.format(n) : amount;
}

export function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : date.format(d);
}

/** Share of the credit limit in use, 0–100. */
export function utilization(balance: string, creditLimit: string): number {
  const limit = Number(creditLimit);
  if (!(limit > 0)) return 0;
  return Math.min(100, Math.max(0, (Number(balance) / limit) * 100));
}

export function fullName(c: { firstName: string; middleName: string | null; lastName: string }): string {
  return [c.firstName, c.middleName, c.lastName].filter(Boolean).join(" ");
}

export const regionLabel: Record<string, string> = {
  west: "West",
  midwest: "Midwest",
  south: "South",
  northeast: "Northeast",
};
