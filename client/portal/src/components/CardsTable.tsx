import type { ReactNode } from "react";
import type { Card } from "../api";

/** "4000000000001000" → "4000 0000 0000 1000" */
export const cardNumber = (n: string) => n.replace(/(\d{4})(?=\d)/g, "$1 ");
/** "2029-11-30" → "11/29" */
const expiry = (date: string) => `${date.slice(5, 7)}/${date.slice(2, 4)}`;
export const isExpired = (c: Card) => c.dateExpired < new Date().toISOString().slice(0, 10);
export const isBlocked = (c: Card) => Boolean(c.blockCode1 || c.blockCode2);

export function CardsTable({ cards, actions }: { cards: Card[]; actions?: (c: Card) => ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Card number</th>
            <th scope="col">Account #</th>
            <th scope="col">Product</th>
            <th scope="col" className="hide-sm">
              Name on card
            </th>
            <th scope="col">Expires</th>
            <th scope="col" className="hide-sm">
              CVV
            </th>
            <th scope="col">Status</th>
            {actions && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.cardNbr}>
              <td className="mono nowrap">{cardNumber(c.cardNbr)}</td>
              <td className="mono">{c.acctNbr}</td>
              <td>{c.prodName ?? c.prodCode}</td>
              <td className="hide-sm">{c.embosserName}</td>
              <td className="mono">{expiry(c.dateExpired)}</td>
              <td className="mono hide-sm">{c.securityCode}</td>
              <td>
                <CardStatus card={c} />
              </td>
              {actions && <td className="row-actions">{actions(c)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CardStatus({ card }: { card: Card }) {
  if (isBlocked(card)) {
    const codes = [card.blockCode1, card.blockCode2].filter(Boolean).join(", ");
    return <span className="badge badge-blocked">Blocked ({codes})</span>;
  }
  if (isExpired(card)) return <span className="badge badge-blocked">Expired</span>;
  if (!card.active) return <span className="badge badge-inactive">Not activated</span>;
  return <span className="badge badge-active">Active</span>;
}
