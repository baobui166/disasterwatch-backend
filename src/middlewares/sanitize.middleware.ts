import type { RequestHandler } from "express";

// Strips keys that look like Mongo operators ("$ne", "$gt"...) or contain a
// "." (dotted-path injection) from a JSON body, recursively. Without this, a
// client can send e.g. {"roleName": {"$ne": "x"}} and have it evaluated as a
// live query operator wherever that field ends up inside a Mongoose filter.
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const sanitize = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sanitize);
  }
  if (isPlainObject(value)) {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith("$") || key.includes(".")) continue;
      clean[key] = sanitize(val);
    }
    return clean;
  }
  return value;
};

// req.query can't be sanitized this way on Express 5 -- it's a getter that
// re-parses the raw query string on every access, so mutating or
// reassigning it here has no effect. That's fine: Express 5's default query
// parser never produces nested objects from bracket notation anyway, so
// req.query values are always strings/arrays/undefined, never operator
// objects. Only req.body (real JSON, can nest arbitrarily) needs this.
export const sanitizeBody: RequestHandler = (req, res, next) => {
  if (req.body && typeof req.body === "object") {
    req.body = sanitize(req.body);
  }
  next();
};

