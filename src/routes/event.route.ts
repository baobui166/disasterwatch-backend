import express from "express";
import eventController from "../controllers/event.controller.ts";
import { asyncHandler } from "../helper/asyncHandler.ts";
import { validate } from "../middlewares/validate.middleware.ts";
import { eventIdParams, listEventsQuery } from "../validations/event.validation.ts";

// Public: anyone can see the disaster map, no sign-in. No per-IP limit either:
// people on mobile networks often share one IP (CGNAT), so one would block
// them together; responses are cacheable instead (see the controller).
const router = express.Router();

// Before "/:id", or "meta" would be taken for an id.
router.get("/meta/last-sync", asyncHandler(eventController.lastSync));
router.get("/", validate({ query: listEventsQuery }), asyncHandler(eventController.list));
router.get("/:id", validate({ params: eventIdParams }), asyncHandler(eventController.getById));

export default router;
