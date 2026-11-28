import { api } from "../../api";
import { AccountsTable } from "../../components/AccountsTable";
import { CardsTable } from "../../components/CardsTable";
import { TransactionsTable } from "../../components/TransactionsTable";
import { Alert, Spinner } from "../../components/ui";
import { fullName, money, useAsync, useSession } from "../../lib";
import { PaymentForm, PurchaseForm } from "./PaymentForms";

/** Customer home: accounts and cards, buying with a card, paying an account, and the transaction history. */
export function MyAccountsPage() {
  const session = useSession();
  const custNbr = session?.custNbr ?? "";
  const customer = useAsync(() => api.getCustomer(custNbr), [custNbr]);
  const accounts = useAsync(() => api.listAccounts(custNbr), [custNbr]);
  const cards = useAsync(() => api.listCards(custNbr), [custNbr]);
  const transactions = useAsync(() => api.listTransactions(custNbr), [custNbr]);
  // After a purchase or payment: new balances and history.
  const refresh = () => {
    accounts.reload();
    transactions.reload();
  };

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

      <div className="card">
        <h2>Your cards</h2>
        <Alert>{cards.error?.message}</Alert>
        {cards.loading && !cards.data ? (
          <Spinner />
        ) : cards.data?.length ? (
          <CardsTable cards={cards.data} />
        ) : (
          <p className="muted">You don't have any cards yet.</p>
        )}
        <p className="muted">To activate a new card or report one lost or stolen, contact the bank.</p>
      </div>

      <div className="columns">
        {cards.data && cards.data.length > 0 && (
          <div className="card">
            <h2>Make a purchase</h2>
            <PurchaseForm cards={cards.data} onDone={refresh} />
          </div>
        )}
        {accounts.data && accounts.data.length > 0 && (
          <div className="card">
            <h2>Make a payment</h2>
            <PaymentForm accounts={accounts.data} onDone={refresh} />
          </div>
        )}
      </div>

      <div className="card">
        <h2>Recent transactions</h2>
        <Alert>{transactions.error?.message}</Alert>
        {transactions.data?.length ? (
          <TransactionsTable transactions={transactions.data} />
        ) : (
          !transactions.loading && <p className="muted">No transactions yet.</p>
        )}
      </div>
    </section>
  );
}
