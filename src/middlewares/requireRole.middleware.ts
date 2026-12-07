import type { RequestHandler } from "express";
import { AuthFailureError, ForbiddenError } from "../core/error.response.ts";
import type { Role } from "../model/user.model.ts";

// Lets a request through only when the signed-in caller has one of `roles`
// (project-spec B4). Goes after `authentication`, which reads the caller's
// current role from the database: `router.use(authentication, requireRole("admin"))`.
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, res, next) => {
    if (!req.user) return next(new AuthFailureError("Not signed in"));
    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError("You do not have access to this"));
    }
    return next();
  };
