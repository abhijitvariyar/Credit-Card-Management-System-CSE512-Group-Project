/** Small building blocks used across the pages. */
import { useEffect, useRef, type ReactNode } from "react";
import { regionLabel } from "../lib";

export function Alert({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "success" }) {
  if (!children) return null;
  return (
    <div className={`alert alert-${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

/** A labelled form control with an optional hint or error message under it. */
export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className={`field${error ? " field-invalid" : ""}`}>
      <span className="field-label">{label}</span>
      {children}
      {(error || hint) && <span className={error ? "field-error" : "field-hint"}>{error || hint}</span>}
    </label>
  );
}

export function RegionBadge({ region }: { region: string }) {
  return (
    <span className={`badge region-${region}`} title="Data fragment (US Census region)">
      {regionLabel(region)}
    </span>
  );
}

export function StatusBadge({ blockCode1, blockCode2 }: { blockCode1: string | null; blockCode2: string | null }) {
  const codes = [blockCode1, blockCode2].filter(Boolean);
  return codes.length ? (
    <span className="badge badge-blocked">Blocked ({codes.join(", ")})</span>
  ) : (
    <span className="badge badge-active">Active</span>
  );
}

/** How much of the credit limit is used: green, then amber from 60%, red from 90%. */
export function UtilizationBar({ balance, creditLimit }: { balance: string; creditLimit: string }) {
  const pct = Math.min(100, (Number(balance) / Number(creditLimit)) * 100 || 0);
  const level = pct >= 90 ? "high" : pct >= 60 ? "mid" : "low";
  return (
    <div className="util" role="meter" aria-label="Credit used" aria-valuenow={Math.round(pct)}>
      <div className={`util-fill util-${level}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** A modal built on the browser's <dialog>, which handles focus, Esc and the backdrop. */
export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-label={title}>
      {open && (
        <>
          <h2>{title}</h2>
          {children}
        </>
      )}
    </dialog>
  );
}

export const Spinner = () => (
  <p className="muted" role="status">
    Loading…
  </p>
);
