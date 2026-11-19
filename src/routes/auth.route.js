"use strict";

const express = require("express");
const authController = require("../controllers/auth.controller");
const { authentication } = require("../authentication/authUtils");
const {
  apiUserLimiter,
  signinIpLimiter,
  signinEmailLimiter,
  signupLimiter,
  refreshLimiter,
} = require("../middlewares/rateLimiter.middleware");
const { validate } = require("../middlewares/validate.middleware");
const authValidation = require("../validations/auth.validation");
const { asyncHandler } = require("../helper/asyncHandler");

const router = express.Router();

router.post(
  "/signup",
  signupLimiter,
  validate(authValidation.signup),
  asyncHandler(authController.signup),
);
router.post(
  "/signin",
  signinIpLimiter,
  validate(authValidation.signin),
  signinEmailLimiter,
  asyncHandler(authController.signin),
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

router.use(authentication, apiUserLimiter);
router.post("/logout", asyncHandler(authController.logout));

module.exports = router;
