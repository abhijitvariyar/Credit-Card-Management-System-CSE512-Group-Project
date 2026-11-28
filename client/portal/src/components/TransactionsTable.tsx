import type { Transaction } from "../api";
import { dateTime, money } from "../lib";

/** Purchases add to the balance; payments (shown with a minus) reduce it. */
export function TransactionsTable({ transactions }: { transactions: Transaction[] }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Description</th>
            <th scope="col" className="num">
              Amount
            </th>
            <th scope="col">Status</th>
            <th scope="col" className="hide-sm">
              Account #
            </th>
            <th scope="col" className="hide-sm">
              Card
            </th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => (
            <tr key={t.transactionId} className={t.status === "declined" ? "muted" : undefined}>
              <td className="nowrap">{dateTime(t.ts)}</td>
              <td>{t.destDesc}</td>
              <td className="num nowrap">{t.debitFlag ? money(t.transAmt) : `−${money(t.transAmt)}`}</td>
              <td>
                {t.status === "approved" ? (
                  <span className="badge badge-active">Approved</span>
                ) : (
                  <span className="badge badge-blocked" title="Declined">
                    Declined: {t.declineReason}
                  </span>
                )}
              </td>
              <td className="mono hide-sm">{t.acctNbr}</td>
              <td className="mono hide-sm">{t.cardNbr ? `•••• ${t.cardNbr.slice(-4)}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
