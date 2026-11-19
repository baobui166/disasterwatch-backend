"use strict";

const { ZodError } = require("zod");
const { BadRequestError } = require("../core/error.response");

const formatZodError = (error) =>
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
const validate = (schemas) => (req, res, next) => {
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

module.exports = { validate };
