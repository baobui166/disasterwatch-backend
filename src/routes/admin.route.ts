import express from "express";
import { authentication } from "../authentication/authUtils.ts";
import adminController from "../controllers/admin.controller.ts";
import { asyncHandler } from "../helper/asyncHandler.ts";
import { apiUserLimiter } from "../middlewares/rateLimiter.middleware.ts";
import { requireRole } from "../middlewares/requireRole.middleware.ts";
import { validate } from "../middlewares/validate.middleware.ts";
import {
  assignBody,
  createTeamBody,
  idParams,
  listQuery,
  statusBody,
  updateTeamBody,
} from "../validations/admin.validation.ts";
import { statsQuery } from "../validations/adminStats.validation.ts";
import { banBody, userListQuery } from "../validations/adminUser.validation.ts";

// The coordinators' dashboard (project-spec module D, docs/admin-dashboard-flow.md).
// Admins only: the role is read from the database on every request.
const router = express.Router();

router.use(authentication, requireRole("admin"), apiUserLimiter);

router.get(
  "/help-requests",
  validate({ query: listQuery }),
  asyncHandler(adminController.listRequests),
);
router.get(
  "/help-requests/:id",
  validate({ params: idParams }),
  asyncHandler(adminController.requestDetail),
);
router.patch(
  "/help-requests/:id/status",
  validate({ params: idParams, body: statusBody }),
  asyncHandler(adminController.changeStatus),
);
router.patch(
  "/help-requests/:id/assign",
  validate({ params: idParams, body: assignBody }),
  asyncHandler(adminController.assign),
);

router.get("/teams", asyncHandler(adminController.listTeams));
router.post("/teams", validate({ body: createTeamBody }), asyncHandler(adminController.createTeam));
router.patch(
  "/teams/:id",
  validate({ params: idParams, body: updateTeamBody }),
  asyncHandler(adminController.updateTeam),
);

router.get("/users", validate({ query: userListQuery }), asyncHandler(adminController.listUsers));
router.patch(
  "/users/:id/ban",
  validate({ params: idParams, body: banBody }),
  asyncHandler(adminController.setBan),
);

router.get("/stats", validate({ query: statsQuery }), asyncHandler(adminController.stats));

export default router;
