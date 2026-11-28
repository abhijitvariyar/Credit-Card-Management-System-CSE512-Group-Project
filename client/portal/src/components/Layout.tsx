import { NavLink, Outlet, useNavigate } from "react-router";
import { api, setSession } from "../api";
import { useSession } from "../lib";

export function Layout() {
  const session = useSession();
  const navigate = useNavigate();

  function logout() {
    api.logout().catch(() => {}); // forget the token on the server too
    setSession(null);
    navigate("/login", { replace: true });
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Card Portal
        </div>
        <nav aria-label="Main">
          {session?.role === "admin" && <NavLink to="/admin/customers">Customers</NavLink>}
          {session?.role === "user" && <NavLink to="/me">My accounts</NavLink>}
          {session?.role === "master" && <NavLink to="/dashboard">Cluster dashboard</NavLink>}
        </nav>
        <div className="who">
          <span className="muted">
            {session?.username}
            {session?.role !== "user" && <span className="badge badge-role">{session?.role}</span>}
          </span>
          <button type="button" className="btn btn-ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
