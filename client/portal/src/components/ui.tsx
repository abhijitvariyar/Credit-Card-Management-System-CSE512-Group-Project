import { useEffect, useId, useRef, type ReactNode } from "react";
import { regionLabel, utilization } from "../lib/format";

export function Alert({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "success" | "info" }) {
  if (!children) return null;
  return (
    <div className={`alert alert-${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
}

/** Label + control + inline error, wired up for screen readers. */
export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={`field${error ? " field-invalid" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": error || hint ? msgId : undefined })}
      {error ? (
        <span id={msgId} className="field-error">
          {error}
        </span>
      ) : hint ? (
        <span id={msgId} className="field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function RegionBadge({ region }: { region: string }) {
  return (
    <span className={`badge region-${region}`} title="Data fragment (US Census region)">
      {regionLabel[region] ?? region}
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

export function UtilizationBar({ balance, creditLimit }: { balance: string; creditLimit: string }) {
  const pct = utilization(balance, creditLimit);
  const level = pct >= 90 ? "high" : pct >= 60 ? "mid" : "low";
  return (
    <div
      className="util"
      role="meter"
      aria-label="Credit used"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={`util-fill util-${level}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Modal built on <dialog>: focus trapping, Esc to close and backdrop come from the browser. */
export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Fall back to the plain `open` attribute where showModal isn't implemented (old browsers, jsdom).
    if (open && !el.open) {
      if (typeof el.showModal === "function") el.showModal();
      else el.setAttribute("open", "");
    }
    if (!open && el.open) {
      if (typeof el.close === "function") el.close();
      else el.removeAttribute("open");
    }
  }, [open]);

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby={titleId}>
      {open && (
        <>
          <h2 id={titleId}>{title}</h2>
          {children}
        </>
      )}
    </dialog>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <p className="muted" role="status">
      {label}
    </p>
  );
}
