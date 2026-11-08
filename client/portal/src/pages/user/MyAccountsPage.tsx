import { api } from "../../api/client";
import { AccountsTable } from "../../components/AccountsTable";
import { Alert, Spinner } from "../../components/ui";
import { fullName, money } from "../../lib/format";
import { useAsync, useSession } from "../../lib/hooks";

/** Customer home (read-only in v1): profile summary and accounts. Cards and transactions come in later milestones. */
export function MyAccountsPage() {
  const session = useSession();
  const custNbr = session?.custNbr ?? "";
  const customer = useAsync(() => api.getCustomer(custNbr), [custNbr]);
  const accounts = useAsync(() => api.listAccounts(custNbr), [custNbr]);

  if (customer.loading && !customer.data) return <Spinner />;
  if (customer.error) return <Alert>{customer.error.message}</Alert>;
  const c = customer.data!;

  const totalAvailable = (accounts.data ?? []).reduce((sum, a) => sum + Number(a.openToBuy), 0);

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Hello, {c.firstName}</h1>
          <p className="muted">{fullName(c)} · Customer {c.custNbr}</p>
        </div>
      </div>

      {accounts.data && accounts.data.length > 0 && (
        <div className="stats">
          <div className="stat">
            <span className="stat-label">Accounts</span>
            <span className="stat-value">{accounts.data.length}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Total available credit</span>
            <span className="stat-value">{money(totalAvailable.toFixed(2))}</span>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Your accounts</h2>
        <Alert>{accounts.error?.message}</Alert>
        {accounts.loading && !accounts.data ? (
          <Spinner />
        ) : accounts.data?.length ? (
          <AccountsTable accounts={accounts.data} />
        ) : (
          <p className="muted">You don't have any accounts yet. Contact the bank to open one.</p>
        )}
      </div>
    </section>
  );
}
