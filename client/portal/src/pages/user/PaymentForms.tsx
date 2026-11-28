/** The customer's money forms: buy with a card, and pay towards an account. */
import { useState, type FormEvent } from "react";
import { ApiError, api, type Account, type Card, type Purchase } from "../../api";
import { cardNumber } from "../../components/CardsTable";
import { Alert, Field } from "../../components/ui";
import { money } from "../../lib";

type Result = { tone: "success" | "error"; text: string };

/** Card details are typed in (not filled from the card list) so the server's checks get exercised. */
export function PurchaseForm({ cards, onDone }: { cards: Card[]; onDone: () => void }) {
  const [form, setForm] = useState<Purchase>({ cardNbr: cards[0]!.cardNbr, securityCode: "", expiry: "", merchant: "", amount: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const set = (key: keyof Purchase) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setResult(undefined);
    setBusy(true);
    try {
      const t = await api.purchase(form);
      setResult(
        t.status === "approved"
          ? { tone: "success", text: `Approved: ${money(t.transAmt)} at ${t.destDesc}.` }
          : { tone: "error", text: `Declined: ${t.declineReason}.` },
      );
      if (t.status === "approved") setForm({ ...form, merchant: "", amount: "" });
      onDone(); // declines are in the history too
    } catch (err) {
      setErrors(err instanceof ApiError ? err.fields : {});
      setResult({ tone: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {result && <Alert tone={result.tone}>{result.text}</Alert>}
      <Field label="Card" error={errors.cardNbr}>
        <select value={form.cardNbr} onChange={set("cardNbr")}>
          {cards.map((c) => (
            <option key={c.cardNbr} value={c.cardNbr}>
              {cardNumber(c.cardNbr)} ({c.prodName ?? c.prodCode})
            </option>
          ))}
        </select>
      </Field>
      <div className="grid-2">
        <Field label="Security code" error={errors.securityCode}>
          <input inputMode="numeric" maxLength={3} placeholder="123" value={form.securityCode} onChange={set("securityCode")} required />
        </Field>
        <Field label="Expiry" error={errors.expiry}>
          <input placeholder="MM/YY" maxLength={5} value={form.expiry} onChange={set("expiry")} required />
        </Field>
        <Field label="Merchant" error={errors.merchant}>
          <input value={form.merchant} onChange={set("merchant")} required />
        </Field>
        <Field label="Amount (USD)" error={errors.amount}>
          <input inputMode="decimal" placeholder="25.00" value={form.amount} onChange={set("amount")} required />
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Processing…" : "Buy"}
        </button>
      </div>
    </form>
  );
}

export function PaymentForm({ accounts, onDone }: { accounts: Account[]; onDone: () => void }) {
  const [acctNbr, setAcctNbr] = useState(accounts[0]!.acctNbr);
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const account = accounts.find((a) => a.acctNbr === acctNbr) ?? accounts[0]!;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setResult(undefined);
    setBusy(true);
    try {
      const t = await api.pay(account.acctNbr, amount);
      setResult({ tone: "success", text: `Paid ${money(t.transAmt)} towards account ${t.acctNbr}.` });
      setAmount("");
      onDone();
    } catch (err) {
      setResult({ tone: "error", text: err instanceof ApiError ? (err.fields.amount ?? err.message) : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {result && <Alert tone={result.tone}>{result.text}</Alert>}
      <div className="grid-2">
        <Field label="Account" hint={`Balance ${money(account.balance)}`}>
          <select value={account.acctNbr} onChange={(e) => setAcctNbr(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.acctNbr} value={a.acctNbr}>
                {a.acctNbr}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount (USD)">
          <input inputMode="decimal" placeholder="100.00" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Paying…" : "Make payment"}
        </button>
      </div>
    </form>
  );
}
