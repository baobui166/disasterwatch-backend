import type { RequestHandler } from "express";
import { ZodError, type ZodType } from "zod";
import { BadRequestError } from "../core/error.response.ts";

declare global {
  namespace Express {
    interface Request {
      // The parsed, coerced query (see `validate` below).
      validatedQuery?: unknown;
    }
  }
}

const formatZodError = (error: ZodError) =>
  error.issues
    .map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`)
    .join("; ");

// Express 5 makes req.params and req.query read-only getters recomputed
// from the URL on every access -- reassigning either (e.g.
// `req.params = parsed`) silently has no effect (verified empirically).
// Only req.body is a plain writable property once express.json() has
// parsed it. So:
//  - body: the parsed/coerced result replaces req.body (safe to reassign).
//  - params: validated for shape only (throws on failure); controllers
//    keep reading the original req.params (an id string doesn't need
//    coercion once its format is confirmed).
//  - query: validated AND the coerced/defaulted result is stashed on
//    req.validatedQuery, since controllers need that (not the raw
//    strings) and can't get it back through req.query itself.
export const validate =
  (schemas: { body?: ZodType; params?: ZodType; query?: ZodType }): RequestHandler =>
  (req, res, next) => {
  try {
    if (schemas.body) req.body = schemas.body.parse(req.body);
    if (schemas.params) schemas.params.parse(req.params);
    if (schemas.query) req.validatedQuery = schemas.query.parse(req.query);
    next();
  } catch (error) {
    if (error instanceof ZodError) {
      return next(new BadRequestError(formatZodError(error)));
    }
    next(error);
  }
};

