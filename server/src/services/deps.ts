import type { KeyedSerializer } from "../db/serializer.js";
import type { TxRunner } from "../db/sql.js";
import { ForbiddenError } from "../errors.js";
import type { Actor, Id } from "../domain/types.js";
import type { RepoFactory } from "../repos/types.js";

export interface ServiceDeps {
  db: TxRunner;
  repos: RepoFactory;
  serializer: KeyedSerializer;
}

export const isAdmin = (actor: Actor) => actor.role === "admin";

/** Admins can see every customer; a user can only see their own. */
export function assertCanAccessCustomer(actor: Actor, custNbr: Id): void {
  if (!isAdmin(actor) && actor.custNbr !== custNbr) {
    throw new ForbiddenError("You can only access your own customer record");
  }
}
