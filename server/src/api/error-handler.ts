import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, NotFoundError } from "../errors.js";

export const notFound: RequestHandler = (req) => {
  throw new NotFoundError(`Route ${req.method} ${req.path}`);
};

/** Single place where errors become HTTP responses: { error: { code, message, details? } }. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }

  // express.json() rejects malformed bodies with a 400-status error of this type.
  if (isObject(err) && err.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Request body is not valid JSON" } });
    return;
  }

  const pgCode = isObject(err) && typeof err.code === "string" ? err.code : undefined;
  if (pgCode === "23505") {
    res.status(409).json({ error: { code: "CONFLICT", message: "A record with that key already exists" } });
    return;
  }
  if (pgCode === "23503") {
    res.status(409).json({
      error: { code: "CONFLICT", message: "A referenced record does not exist or is still in use" },
    });
    return;
  }

  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL", message: "Internal server error" } });
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}
