import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { ApiError, api } from "../api/client";
import { setSession } from "../api/session";
import { homeFor } from "../components/RequireAuth";
import { Alert, Field } from "../components/ui";
import { useSession } from "../lib/hooks";

export function LoginPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (session) return <Navigate to={homeFor(session.role)} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const s = await api.login(username, password);
      setSession(s);
      const from = (location.state as { from?: string } | null)?.from;
      // Only return to the page they came from if it belongs to their role's area.
      const allowed = from && (s.role === "admin" ? from.startsWith("/admin") : from.startsWith("/me"));
      navigate(allowed ? from : homeFor(s.role), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand brand-lg">
          <span className="brand-mark" aria-hidden="true" />
          Card Portal
        </div>
        <p className="muted">Sign in with your staff or customer account.</p>
        <Alert>{error}</Alert>
        <Field label="Username">
          {(a) => (
            <input
              {...a}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              required
            />
          )}
        </Field>
        <Field label="Password">
          {(a) => (
            <input
              {...a}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          )}
        </Field>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
