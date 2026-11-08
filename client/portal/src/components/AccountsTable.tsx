import type { ReactNode } from "react";
import type { Account } from "../api/types";
import { money, shortDate } from "../lib/format";
import { StatusBadge, UtilizationBar } from "./ui";

export function AccountsTable({
  accounts,
  actions,
}: {
  accounts: Account[];
  /** Per-row action buttons (admin only). */
  actions?: (a: Account) => ReactNode;
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Account #</th>
            <th scope="col" className="num">
              Credit limit
            </th>
            <th scope="col" className="num">
              Balance
            </th>
            <th scope="col" className="num">
              Available
            </th>
            <th scope="col" className="hide-sm">
              Used
            </th>
            <th scope="col">Status</th>
            <th scope="col" className="hide-sm">
              Opened
            </th>
            {actions && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.acctNbr}>
              <td className="mono">{a.acctNbr}</td>
              <td className="num">{money(a.creditLimit)}</td>
              <td className="num">{money(a.balance)}</td>
              <td className="num strong">{money(a.openToBuy)}</td>
              <td className="hide-sm">
                <UtilizationBar balance={a.balance} creditLimit={a.creditLimit} />
              </td>
              <td>
                <StatusBadge blockCode1={a.blockCode1} blockCode2={a.blockCode2} />
              </td>
              <td className="hide-sm">{shortDate(a.dateCreated)}</td>
              {actions && <td className="row-actions">{actions(a)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
