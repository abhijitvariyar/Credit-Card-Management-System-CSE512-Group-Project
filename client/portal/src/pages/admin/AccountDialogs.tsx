import { useState, type FormEvent } from "react";
import { ApiError, api } from "../../api/client";
import type { Account } from "../../api/types";
import { Alert, Dialog, Field } from "../../components/ui";
import { money } from "../../lib/format";

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}

/** Inline form under the accounts table. */
export function OpenAccountForm({ custNbr, onOpened }: { custNbr: string; onOpened: (a: Account) => void }) {
  const [limit, setLimit] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const a = await api.openAccount(custNbr, limit);
      setLimit("");
      onOpened(a);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors().creditLimit ?? err.message) : messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <Field label="Credit limit (USD)" error={error}>
        {(a) => (
          <input
            {...a}
            inputMode="decimal"
            placeholder="5000.00"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            required
          />
        )}
      </Field>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? "Opening…" : "Open account"}
      </button>
    </form>
  );
}

export function EditAccountDialog({
  account,
  onClose,
  onSaved,
}: {
  account: Account | null;
  onClose: () => void;
  onSaved: (a: Account) => void;
}) {
  return (
    <Dialog open={account !== null} title={`Edit account ${account?.acctNbr ?? ""}`} onClose={onClose}>
      {account && <EditAccountForm key={account.acctNbr} account={account} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function EditAccountForm({
  account,
  onClose,
  onSaved,
}: {
  account: Account;
  onClose: () => void;
  onSaved: (a: Account) => void;
}) {
  const [limit, setLimit] = useState(account.creditLimit);
  const [block1, setBlock1] = useState(account.blockCode1 ?? "");
  const [block2, setBlock2] = useState(account.blockCode2 ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const patch: { creditLimit?: string; blockCode1?: string | null; blockCode2?: string | null } = {};
    if (limit.trim() !== account.creditLimit) patch.creditLimit = limit.trim();
    if (block1.trim() !== (account.blockCode1 ?? "")) patch.blockCode1 = block1.trim() || null;
    if (block2.trim() !== (account.blockCode2 ?? "")) patch.blockCode2 = block2.trim() || null;
    if (Object.keys(patch).length === 0) return onClose();

    setErrors({});
    setError(undefined);
    setBusy(true);
    try {
      onSaved(await api.updateAccount(account.acctNbr, patch));
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <p className="muted">
        Current balance {money(account.balance)}. The new limit can't be lower than the balance; available credit is
        recalculated automatically.
      </p>
      <Alert>{error}</Alert>
      <Field label="Credit limit (USD)" error={errors.creditLimit}>
        {(a) => <input {...a} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} required />}
      </Field>
      <div className="grid-2">
        <Field label="Block code 1" error={errors.blockCode1} hint="Leave empty to clear">
          {(a) => <input {...a} maxLength={10} value={block1} onChange={(e) => setBlock1(e.target.value)} />}
        </Field>
        <Field label="Block code 2" error={errors.blockCode2} hint="Leave empty to clear">
          {(a) => <input {...a} maxLength={10} value={block2} onChange={(e) => setBlock2(e.target.value)} />}
        </Field>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}

/** Confirmation for destructive actions; shows the server's refusal (e.g. non-zero balance) inline. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setError(undefined);
    setBusy(true);
    try {
      await onConfirm();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setError(undefined);
    onClose();
  }

  return (
    <Dialog open={open} title={title} onClose={close}>
      <p>{body}</p>
      <Alert>{error}</Alert>
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn btn-danger" onClick={confirm} disabled={busy}>
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
