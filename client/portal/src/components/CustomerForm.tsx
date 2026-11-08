/** Form for creating a customer or editing one. When editing, only changed fields are sent. */
import { useState, type FormEvent } from "react";
import { ApiError, type Customer, type CustomerInput } from "../api";
import { US_STATES } from "../usStates";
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

/** The customer's fields as form strings (null becomes ""). */
const toValues = (c?: Customer) =>
  Object.fromEntries(Object.keys(EMPTY).map((k) => [k, c?.[k as keyof CustomerInput] ?? ""])) as Values;

type Login = { username: string; password: string };

export function CustomerForm(props: {
  initial?: Customer; // set when editing
  allowLogin?: boolean; // show "create an online login" (new customers only)
  submitLabel: string;
  onSubmit: (values: Partial<CustomerInput>, login?: Login) => Promise<void>;
  onCancel?: () => void;
}) {
  const { initial, allowLogin, submitLabel, onSubmit, onCancel } = props;
  const [values, setValues] = useState(() => toValues(initial));
  const [withLogin, setWithLogin] = useState(false);
  const [login, setLogin] = useState<Login>({ username: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);

    const before = toValues(initial);
    const changed = initial ? Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== before[k as keyof Values])) : values;
    if (Object.keys(changed).length === 0) return setFormError("Nothing has changed.");

    setBusy(true);
    try {
      await onSubmit(changed, allowLogin && withLogin ? login : undefined);
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      setErrors(fields);
      setFormError(Object.keys(fields).length ? "Please fix the highlighted fields." : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const text = (key: keyof Values, label: string, opts: { required?: boolean; type?: string } = {}) => (
    <Field label={opts.required ? label : `${label} (optional)`} error={errors[key]}>
      <input
        type={opts.type ?? "text"}
        value={values[key]}
        onChange={(e) => setValues({ ...values, [key]: e.target.value })}
        required={opts.required}
        autoComplete="off"
      />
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
            hint={initial && "Changing to a state in another region moves this customer's data to that fragment."}
          >
            <select value={values.state} onChange={(e) => setValues({ ...values, state: e.target.value })} required>
              <option value="" disabled>
                Select a state
              </option>
              {US_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name} ({code})
                </option>
              ))}
            </select>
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
                <input value={login.username} onChange={(e) => setLogin({ ...login, username: e.target.value })} autoComplete="off" required />
              </Field>
              <Field label="Temporary password" error={errors["login.password"]} hint="At least 8 characters">
                <input
                  type="password"
                  value={login.password}
                  onChange={(e) => setLogin({ ...login, password: e.target.value })}
                  autoComplete="new-password"
                  required
                />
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
