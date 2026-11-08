import type { Request, RequestHandler } from "express";
import type { Actor, Role } from "../domain/types.js";
import { ForbiddenError, UnauthorizedError } from "../errors.js";
import type { AuthService } from "../services/auth-service.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      actor?: Actor;
    }
  }
}

/** Requires a valid `Authorization: Bearer <jwt>` header and attaches the caller to req.actor. */
export function authenticate(auth: AuthService): RequestHandler {
  return (req, _res, next) => {
    const match = /^Bearer\s+(.+)$/i.exec(req.header("authorization") ?? "");
    if (!match?.[1]) throw new UnauthorizedError();
    req.actor = auth.verify(match[1]);
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!roles.includes(actorOf(req).role)) throw new ForbiddenError(`Requires role: ${roles.join(" or ")}`);
    next();
  };
}

export function actorOf(req: Request): Actor {
  if (!req.actor) throw new UnauthorizedError();
  return req.actor;
}
