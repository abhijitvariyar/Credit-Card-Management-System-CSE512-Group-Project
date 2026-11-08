import { useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import type { Customer, CustomerInput } from "../api/types";
import { US_STATES } from "../lib/usStates";
import { Alert, Field } from "./ui";

const EMPTY: CustomerInput = {
  firstName: "",
  middleName: "",
  lastName: "",
  primPhoneNo: "",
  seconPhoneNo: "",
  email: "",
  addressLine1: "",
  addressLine2: "",
  addressLine3: "",
  city: "",
  state: "",
};

type Values = Record<keyof CustomerInput, string>;

function toValues(c?: Customer): Values {
  const base = { ...EMPTY, ...(c ?? {}) };
  return Object.fromEntries(Object.keys(EMPTY).map((k) => [k, base[k as keyof CustomerInput] ?? ""])) as Values;
}

export interface CustomerFormProps {
  /** Present when editing: only changed fields are submitted. */
  initial?: Customer;
  /** Show the "create an online login" section (new customers only). */
  allowLogin?: boolean;
  submitLabel: string;
  onSubmit: (values: Partial<CustomerInput>, login?: { username: string; password: string }) => Promise<void>;
  onCancel?: () => void;
}

export function CustomerForm({ initial, allowLogin, submitLabel, onSubmit, onCancel }: CustomerFormProps) {
  const [values, setValues] = useState<Values>(() => toValues(initial));
  const [withLogin, setWithLogin] = useState(false);
  const [login, setLogin] = useState({ username: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const set = (key: keyof Values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);

    let payload: Partial<CustomerInput> = values;
    if (initial) {
      const before = toValues(initial);
      payload = Object.fromEntries(
        Object.entries(values).filter(([k, v]) => v !== before[k as keyof Values]),
      ) as Partial<CustomerInput>;
      if (Object.keys(payload).length === 0) {
        setFormError("Nothing has changed.");
        return;
      }
    }

    setBusy(true);
    try {
      await onSubmit(payload, allowLogin && withLogin ? login : undefined);
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = err.fieldErrors();
        setErrors(fields);
        setFormError(Object.keys(fields).length ? "Please fix the highlighted fields." : err.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const text = (key: keyof Values, label: string, opts: { required?: boolean; type?: string; autoComplete?: string } = {}) => (
    <Field label={opts.required ? label : `${label} (optional)`} error={errors[key]}>
      {(a) => (
        <input
          {...a}
          type={opts.type ?? "text"}
          value={values[key]}
          onChange={set(key)}
          required={opts.required}
          autoComplete={opts.autoComplete ?? "off"}
        />
      )}
    </Field>
  );

  return (
    <form className="form" onSubmit={submit}>
      <Alert>{formError}</Alert>

      <fieldset>
        <legend>Name</legend>
        <div className="grid-3">
          {text("firstName", "First name", { required: true })}
          {text("middleName", "Middle name")}
          {text("lastName", "Last name", { required: true })}
        </div>
      </fieldset>

      <fieldset>
        <legend>Contact</legend>
        <div className="grid-3">
          {text("email", "Email", { required: true, type: "email" })}
          {text("primPhoneNo", "Primary phone", { required: true, type: "tel" })}
          {text("seconPhoneNo", "Secondary phone", { type: "tel" })}
        </div>
      </fieldset>

      <fieldset>
        <legend>Address</legend>
        <div className="grid-1">
          {text("addressLine1", "Address line 1", { required: true })}
          {text("addressLine2", "Address line 2")}
          {text("addressLine3", "Address line 3")}
        </div>
        <div className="grid-2">
          {text("city", "City", { required: true })}
          <Field
            label="State"
            error={errors.state}
            hint={initial ? "Changing to a state in another region moves this customer's data to that fragment." : undefined}
          >
            {(a) => (
              <select {...a} value={values.state} onChange={set("state")} required>
                <option value="" disabled>
                  Select a state
                </option>
                {US_STATES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name} ({code})
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </fieldset>

      {allowLogin && (
        <fieldset>
          <legend>Online access</legend>
          <label className="check">
            <input type="checkbox" checked={withLogin} onChange={(e) => setWithLogin(e.target.checked)} />
            Create a login so the customer can sign in to the portal
          </label>
          {withLogin && (
            <div className="grid-2">
              <Field label="Username" error={errors["login.username"]} hint="3–50 characters: letters, digits, _ . -">
                {(a) => (
                  <input
                    {...a}
                    value={login.username}
                    onChange={(e) => setLogin((l) => ({ ...l, username: e.target.value }))}
                    autoComplete="off"
                    required
                  />
                )}
              </Field>
              <Field label="Temporary password" error={errors["login.password"]} hint="At least 8 characters">
                {(a) => (
                  <input
                    {...a}
                    type="password"
                    value={login.password}
                    onChange={(e) => setLogin((l) => ({ ...l, password: e.target.value }))}
                    autoComplete="new-password"
                    required
                  />
                )}
              </Field>
            </div>
          )}
        </fieldset>
      )}

      <div className="actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
