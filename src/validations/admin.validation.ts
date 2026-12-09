import { z } from "zod";
import LIMITS from "../core/limits.ts";
import { isObjectId } from "../helper/objectId.ts";
import { normalizeVnPhone } from "../helper/phone.ts";
import {
  CLOSED_STATUSES,
  HELP_CATEGORIES,
  OPEN_STATUSES,
  REJECT_REASONS,
} from "../model/helpRequest.model.ts";
import { TEAM_CAPACITY, TEAM_RADIUS_KM } from "../model/team.model.ts";
import type { ListQuery, StatusInput } from "../services/adminRequest.service.ts";
import type { TeamInput } from "../services/team.service.ts";

const objectId = (what?: string) =>
  z.string().refine(isObjectId, { message: what ? `Invalid ${what} id` : "Invalid id" });

export const idParams = z.object({ id: objectId() });

// GET /admin/help-requests. Open requests come all at once; closed ones a page
// at a time, newest first, and only they take filters and paging.
export const listQuery = z
  .object({
    scope: z.enum(["open", "closed"]).default("open"),
    status: z.enum(CLOSED_STATUSES).optional(),
    category: z.enum(HELP_CATEGORIES).optional(),
    cursor: objectId("cursor").optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .superRefine((query, ctx) => {
    if (query.scope !== "open") return;
    for (const key of ["status", "category", "cursor", "limit"] as const) {
      if (query[key] !== undefined) {
        ctx.addIssue({ code: "custom", path: [key], message: "only comes with scope=closed" });
      }
    }
  })
  .transform((query) => ({ ...query, limit: query.limit ?? 50 })) satisfies z.ZodType<ListQuery>;

const note = z.string().trim().max(LIMITS.NOTE).optional();

// PATCH /admin/help-requests/:id/status. Which moves are allowed is the
// service's rule; here, that each field comes only with the move it belongs to.
export const statusBody = z
  .object({
    from: z.enum(OPEN_STATUSES),
    to: z.enum(["verified", "completed", "rejected"]),
    teamId: objectId("team").nullable().optional(),
    reason: z.enum(REJECT_REASONS).optional(),
    duplicateOf: objectId("request").optional(),
    note,
  })
  .superRefine((body, ctx) => {
    const misplaced = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (body.to === "rejected" && !body.reason) misplaced("reason", "is required to refuse");
    if (body.to !== "rejected" && body.reason) misplaced("reason", "only comes with a refusal");
    if (body.teamId !== undefined && body.to !== "verified") misplaced("teamId", "only comes with verifying");
    if (body.duplicateOf && body.reason !== "duplicate") misplaced("duplicateOf", "only comes with the duplicate reason");
  }) satisfies z.ZodType<StatusInput>;

// PATCH /admin/help-requests/:id/assign: a team, or null for none.
export const assignBody = z.object({ teamId: objectId("team").nullable() });

const phone = z
  .string()
  .max(LIMITS.PHONE)
  .transform((raw, ctx) => {
    const normalized = normalizeVnPhone(raw);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: "must be a Vietnamese phone number" });
      return z.NEVER;
    }
    return normalized;
  });

const teamFields = {
  name: z.string().trim().min(1).max(LIMITS.TEAM_NAME),
  leaderPhone: phone,
  base: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  radiusKm: z.number().min(TEAM_RADIUS_KM.min).max(TEAM_RADIUS_KM.max),
  categories: z
    .array(z.enum(HELP_CATEGORIES))
    .min(1)
    .transform((list) => [...new Set(list)]),
  capacity: z.number().int().min(TEAM_CAPACITY.min).max(TEAM_CAPACITY.max),
  active: z.boolean(),
};

// POST /admin/teams.
export const createTeamBody = z.object({
  ...teamFields,
  active: teamFields.active.default(true),
}) satisfies z.ZodType<TeamInput>;

// PATCH /admin/teams/:id: only the fields sent change.
export const updateTeamBody = z
  .object(teamFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: "nothing to change" });
