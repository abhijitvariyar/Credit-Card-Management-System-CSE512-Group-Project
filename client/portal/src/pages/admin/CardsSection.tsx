/** The admin's cards panel on a customer page: the cards, their controls, and the "issue card" form. */
import { useState, type FormEvent } from "react";
import { ApiError, api, type Account, type Card } from "../../api";
import { CardsTable, cardNumber, isBlocked, isExpired } from "../../components/CardsTable";
import { Alert, Dialog, Field } from "../../components/ui";
import { useAsync } from "../../lib";

const BLOCK_REASONS = [
  ["L", "Lost"],
  ["S", "Stolen"],
  ["F", "Suspected fraud"],
] as const;

export function CardsSection(props: {
  accounts: Account[];
  cards: Card[] | undefined;
  cardsError?: Error;
  /** Called after any change, with a message for the page; the page reloads the cards. */
  onChanged: (message: string) => void;
}) {
  const { accounts, cards, onChanged } = props;
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>(); // card number with a request in flight
  const [blocking, setBlocking] = useState<Card | null>(null);

  async function run(card: Card, action: () => Promise<unknown>, message: string) {
    setError(undefined);
    setBusy(card.cardNbr);
    try {
      await action();
      onChanged(message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="card">
      <h2>Cards</h2>
      <Alert>{props.cardsError?.message ?? error}</Alert>
      {cards?.length === 0 && <p className="muted">No cards yet.</p>}
      {cards && cards.length > 0 && (
        <CardsTable
          cards={cards}
          actions={(c) =>
            isBlocked(c) ? (
              <button
                className="btn btn-sm"
                disabled={busy === c.cardNbr}
                onClick={() => run(c, () => api.unblockCard(c.cardNbr), `Card ${cardNumber(c.cardNbr)} unblocked.`)}
              >
                Unblock
              </button>
            ) : (
              <>
                {!c.active && !isExpired(c) && (
                  <button
                    className="btn btn-sm"
                    disabled={busy === c.cardNbr}
                    onClick={() => run(c, () => api.activateCard(c.cardNbr), `Card ${cardNumber(c.cardNbr)} activated.`)}
                  >
                    Activate
                  </button>
                )}
                <button className="btn btn-sm btn-danger-ghost" disabled={busy === c.cardNbr} onClick={() => setBlocking(c)}>
                  Block
                </button>
              </>
            )
          }
        />
      )}
      {accounts.length > 0 ? (
        <IssueCardForm accounts={accounts} onIssued={(c) => onChanged(`Card ${cardNumber(c.cardNbr)} issued. Activate it once the customer has it.`)} />
      ) : (
        <p className="muted">Open an account before issuing a card.</p>
      )}

      <BlockCardDialog
        card={blocking}
        onClose={() => setBlocking(null)}
        onBlocked={(c) => {
          setBlocking(null);
          onChanged(`Card ${cardNumber(c.cardNbr)} blocked.`);
        }}
      />
    </div>
  );
}

/** Inline form under the cards table: account, product and (optionally) the name on the card. */
function IssueCardForm({ accounts, onIssued }: { accounts: Account[]; onIssued: (c: Card) => void }) {
  const products = useAsync(() => api.listProducts(), []);
  const [acctNbr, setAcctNbr] = useState(accounts[0]!.acctNbr);
  const [prodCode, setProdCode] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Keep the chosen account valid when accounts are opened or closed.
  const account = accounts.some((a) => a.acctNbr === acctNbr) ? acctNbr : accounts[0]!.acctNbr;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setError(undefined);
    setBusy(true);
    try {
      onIssued(await api.issueCard(account, prodCode, name));
      setName("");
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      setErrors(fields);
      if (Object.keys(fields).length === 0) setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <Alert>{error ?? products.error?.message}</Alert>
      <Field label="Account">
        <select value={account} onChange={(e) => setAcctNbr(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.acctNbr} value={a.acctNbr}>
              {a.acctNbr}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Product" error={errors.prodCode}>
        <select value={prodCode} onChange={(e) => setProdCode(e.target.value)} required>
          <option value="" disabled>
            Select a product
          </option>
          {products.data?.map((p) => (
            <option key={p.prodCode} value={p.prodCode}>
              {p.prodName} ({p.interestRate}% APR)
            </option>
          ))}
        </select>
      </Field>
      <Field label="Name on card (optional)" error={errors.embosserName}>
        <input maxLength={26} placeholder="Customer's name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? "Issuing…" : "Issue card"}
      </button>
    </form>
  );
}

function BlockCardDialog(props: { card: Card | null; onClose: () => void; onBlocked: (c: Card) => void }) {
  const { card } = props;
  return (
    <Dialog open={card !== null} title={`Block card ${card ? cardNumber(card.cardNbr) : ""}`} onClose={props.onClose}>
      {card && <BlockCardForm key={card.cardNbr} {...props} card={card} />}
    </Dialog>
  );
}

function BlockCardForm({ card, onClose, onBlocked }: { card: Card; onClose: () => void; onBlocked: (c: Card) => void }) {
  const [reason, setReason] = useState<string>(BLOCK_REASONS[0][0]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      onBlocked(await api.blockCard(card.cardNbr, reason));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <p className="muted">A blocked card can't be used for purchases until it is unblocked.</p>
      <Alert>{error}</Alert>
      <Field label="Reason">
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          {BLOCK_REASONS.map(([code, label]) => (
            <option key={code} value={code}>
              {label} ({code})
            </option>
          ))}
        </select>
      </Field>
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn btn-danger" disabled={busy}>
          {busy ? "Blocking…" : "Block card"}
        </button>
      </div>
    </form>
  );
}
