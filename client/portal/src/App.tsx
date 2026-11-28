import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { RequireAuth, homeFor } from "./components/RequireAuth";
import { useSession } from "./lib";
import { LoginPage } from "./pages/LoginPage";
import { CustomerDetailPage } from "./pages/admin/CustomerDetailPage";
import { CustomersPage } from "./pages/admin/CustomersPage";
import { NewCustomerPage } from "./pages/admin/NewCustomerPage";
import { MyAccountsPage } from "./pages/user/MyAccountsPage";
import { Spinner } from "./components/ui";

// Only the master account opens the dashboard, so its code is downloaded only then.
const DashboardPage = lazy(() => import("./pages/master/DashboardPage"));

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Home />} />
        <Route
          path="admin/customers"
          element={
            <RequireAuth role="admin">
              <CustomersPage />
            </RequireAuth>
          }
        />
        <Route
          path="admin/customers/new"
          element={
            <RequireAuth role="admin">
              <NewCustomerPage />
            </RequireAuth>
          }
        />
        <Route
          path="admin/customers/:custNbr"
          element={
            <RequireAuth role="admin">
              <CustomerDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="me"
          element={
            <RequireAuth role="user">
              <MyAccountsPage />
            </RequireAuth>
          }
        />
        <Route
          path="dashboard"
          element={
            <RequireAuth role="master">
              <Suspense fallback={<Spinner />}>
                <DashboardPage />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

function Home() {
  const session = useSession();
  return <Navigate to={session ? homeFor(session.role) : "/login"} replace />;
}

function NotFound() {
  return (
    <section className="empty">
      <h1>Page not found</h1>
      <Link to="/">Go home</Link>
    </section>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
