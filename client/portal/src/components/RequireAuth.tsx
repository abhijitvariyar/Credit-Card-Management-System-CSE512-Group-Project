import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import type { Role } from "../api/types";
import { useSession } from "../lib/hooks";

/** Sends signed-out visitors to /login (remembering where they were going) and wrong roles home. */
export function RequireAuth({ role, children }: { role?: Role; children: ReactNode }) {
  const session = useSession();
  const location = useLocation();

  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (role && session.role !== role) return <Navigate to={homeFor(session.role)} replace />;
  return children;
}

export const homeFor = (role: Role) => (role === "admin" ? "/admin/customers" : "/me");
