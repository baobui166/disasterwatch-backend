import express from "express";
import authController from "../controllers/auth.controller.ts";
import { authentication } from "../authentication/authUtils.ts";
import {
  apiUserLimiter,
  loginIpLimiter,
  loginEmailLimiter,
  registerLimiter,
  refreshLimiter,
  passwordGuessLimiter,
} from "../middlewares/rateLimiter.middleware.ts";
import { validate } from "../middlewares/validate.middleware.ts";
import * as authValidation from "../validations/auth.validation.ts";
import { asyncHandler } from "../helper/asyncHandler.ts";

const router = express.Router();

// Signed in: who is calling (`authentication`), then that person's limit.
// Put on each route, not on the router, so a path that does not exist here
// is a 404 rather than a 401.
const signedIn = [authentication, apiUserLimiter];

router.post(
  "/register",
  registerLimiter,
  validate(authValidation.register),
  asyncHandler(authController.register),
);
router.post(
  "/login",
  loginIpLimiter,
  validate(authValidation.login),
  loginEmailLimiter,
  asyncHandler(authController.login),
);
// Deliberately not behind `authentication` -- its whole purpose is to mint a
// new access token once the old one has expired, so requiring a valid
// access token here would defeat it. Identifies the caller via x-client-id
// + the refresh-token cookie instead (see auth.service.refreshToken).
router.post(
  "/refresh-token",
  refreshLimiter,
  asyncHandler(authController.refreshToken),
);

router.post("/logout", ...signedIn, asyncHandler(authController.logout));
router.get("/me", ...signedIn, asyncHandler(authController.me));
router.patch(
  "/me",
  ...signedIn,
  passwordGuessLimiter,
  validate(authValidation.updateMe),
  asyncHandler(authController.updateMe),
);

export default router;
