import express from "express";
import { authentication } from "../authentication/authUtils.ts";
import helpRequestController from "../controllers/helpRequest.controller.ts";
import { asyncHandler } from "../helper/asyncHandler.ts";
import {
  apiUserLimiter,
  helpRequestIpLimiter,
  helpRequestUserLimiter,
} from "../middlewares/rateLimiter.middleware.ts";
import { validate } from "../middlewares/validate.middleware.ts";
import {
  createHelpRequestBody,
  helpRequestIdParams,
} from "../validations/helpRequest.validation.ts";

// Help requests (project-spec module C). Anyone signed in may send one, for
// themselves or for someone else; each sees only their own.
const router = express.Router();

const signedIn = [authentication, apiUserLimiter];

router.post(
  "/",
  helpRequestIpLimiter,
  ...signedIn,
  helpRequestUserLimiter,
  validate({ body: createHelpRequestBody }),
  asyncHandler(helpRequestController.create),
);
router.get("/mine", ...signedIn, asyncHandler(helpRequestController.listMine));
router.patch(
  "/:id/cancel",
  ...signedIn,
  validate({ params: helpRequestIdParams }),
  asyncHandler(helpRequestController.cancel),
);

export default router;
