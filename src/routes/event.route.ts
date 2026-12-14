import express from "express";
import eventController from "../controllers/event.controller.ts";
import { asyncHandler } from "../helper/asyncHandler.ts";
import { publicEventsIpLimiter } from "../middlewares/rateLimiter.middleware.ts";
import { validate } from "../middlewares/validate.middleware.ts";
import { eventIdParams, listEventsQuery } from "../validations/event.validation.ts";

// Public: anyone can see the disaster map, no sign-in. People on mobile
// networks often share one IP (CGNAT), so the per-IP limit is only a wide
// ceiling against scripts (see publicEventsIpLimiter); responses are also
// cacheable for a minute (see the controller).
const router = express.Router();

router.use(publicEventsIpLimiter);

// Before "/:id", or "meta" would be taken for an id.
router.get("/meta/last-sync", asyncHandler(eventController.lastSync));
router.get("/", validate({ query: listEventsQuery }), asyncHandler(eventController.list));
router.get("/:id", validate({ params: eventIdParams }), asyncHandler(eventController.getById));

export default router;
