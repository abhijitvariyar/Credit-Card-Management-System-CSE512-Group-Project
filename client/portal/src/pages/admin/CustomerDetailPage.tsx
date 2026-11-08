import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ApiError, api } from "../../api/client";
import type { Account, Customer } from "../../api/types";
import { AccountsTable } from "../../components/AccountsTable";
import { CustomerForm } from "../../components/CustomerForm";
import { Alert, RegionBadge, Spinner } from "../../components/ui";
import { fullName } from "../../lib/format";
import { useAsync } from "../../lib/hooks";
import { ConfirmDialog, EditAccountDialog, OpenAccountForm } from "./AccountDialogs";

export function CustomerDetailPage() {
  const { custNbr = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [flash, setFlash] = useState<string | undefined>(
    (location.state as { created?: boolean } | null)?.created ? "Customer created." : undefined,
  );
  const [editing, setEditing] = useState(false);
  const [editAccount, setEditAccount] = useState<Account | null>(null);
  const [closeAccount, setCloseAccount] = useState<Account | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const customer = useAsync(() => api.getCustomer(custNbr), [custNbr]);
  const accounts = useAsync(() => api.listAccounts(custNbr), [custNbr]);

  if (customer.loading && !customer.data) return <Spinner />;
  if (customer.error) {
    const notFound = customer.error instanceof ApiError && customer.error.status === 404;
    return (
      <section>
        <Alert>{notFound ? `Customer ${custNbr} does not exist.` : customer.error.message}</Alert>
        <Link to="/admin/customers">← Back to customers</Link>
      </section>
    );
  }
  const c = customer.data!;

  return (
    <section>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/admin/customers">Customers</Link> / {c.custNbr}
      </nav>

      <div className="page-head">
        <div>
          <h1>{fullName(c)}</h1>
          <p className="muted">
            Customer <span className="mono">{c.custNbr}</span> · <RegionBadge region={c.region} />
          </p>
        </div>
        <div className="actions">
          {!editing && (
            <button className="btn" onClick={() => setEditing(true)}>
              Edit profile
            </button>
          )}
          <button className="btn btn-danger-ghost" onClick={() => setConfirmDelete(true)}>
            Delete customer
          </button>
        </div>
      </div>

      <Alert tone="success">{flash}</Alert>

      <div className="card">
        <h2>Profile</h2>
        {editing ? (
          <CustomerForm
            initial={c}
            submitLabel="Save profile"
            onCancel={() => setEditing(false)}
            onSubmit={async (patch) => {
              const updated = await api.updateCustomer(c.custNbr, patch);
              const moved = updated.region !== c.region;
              customer.setData(updated);
              setEditing(false);
              setFlash(
                moved
                  ? `Profile saved. The customer moved to the ${updated.region} region; their accounts moved with them.`
                  : "Profile saved.",
              );
              if (moved) accounts.reload();
            }}
          />
        ) : (
          <ProfileView c={c} />
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Accounts</h2>
        </div>
        <Alert>{accounts.error?.message}</Alert>
        {accounts.data?.length === 0 && <p className="muted">No accounts yet.</p>}
        {accounts.data && accounts.data.length > 0 && (
          <AccountsTable
            accounts={accounts.data}
            actions={(a) => (
              <>
                <button className="btn btn-sm" onClick={() => setEditAccount(a)}>
                  Edit
                </button>
                <button className="btn btn-sm btn-danger-ghost" onClick={() => setCloseAccount(a)}>
                  Close
                </button>
              </>
            )}
          />
        )}
        <OpenAccountForm
          custNbr={c.custNbr}
          onOpened={(a) => {
            accounts.setData([...(accounts.data ?? []), a]);
            setFlash(`Account ${a.acctNbr} opened.`);
          }}
        />
      </div>

      <EditAccountDialog
        account={editAccount}
        onClose={() => setEditAccount(null)}
        onSaved={(updated) => {
          accounts.setData((accounts.data ?? []).map((a) => (a.acctNbr === updated.acctNbr ? updated : a)));
          setEditAccount(null);
          setFlash(`Account ${updated.acctNbr} updated.`);
        }}
      />

      <ConfirmDialog
        open={closeAccount !== null}
        title={`Close account ${closeAccount?.acctNbr ?? ""}?`}
        body="The account and all of its cards will be removed. Accounts with an outstanding balance can't be closed."
        confirmLabel="Close account"
        onClose={() => setCloseAccount(null)}
        onConfirm={async () => {
          const acctNbr = closeAccount!.acctNbr;
          await api.closeAccount(acctNbr);
          accounts.setData((accounts.data ?? []).filter((a) => a.acctNbr !== acctNbr));
          setCloseAccount(null);
          setFlash(`Account ${acctNbr} closed.`);
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${fullName(c)}?`}
        body="This removes the customer with all their accounts, cards and online login. Customers with an outstanding balance on any account can't be deleted."
        confirmLabel="Delete customer"
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await api.deleteCustomer(c.custNbr);
          navigate("/admin/customers", { replace: true });
        }}
      />
    </section>
  );
}

function ProfileView({ c }: { c: Customer }) {
  const address = [c.addressLine1, c.addressLine2, c.addressLine3, `${c.city}, ${c.state}`, c.country]
    .filter(Boolean)
    .join("\n");
  return (
    <dl className="dl">
      <dt>Email</dt>
      <dd>{c.email}</dd>
      <dt>Phone</dt>
      <dd>
        {c.primPhoneNo}
        {c.seconPhoneNo && <span className="muted"> · {c.seconPhoneNo}</span>}
      </dd>
      <dt>Address</dt>
      <dd className="pre">{address}</dd>
    </dl>
  );
}
