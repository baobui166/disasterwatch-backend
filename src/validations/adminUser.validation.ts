import { z } from "zod";
import LIMITS from "../core/limits.ts";
import { REJECT_REASONS } from "../model/helpRequest.model.ts";
import type { BanInput, UserListQuery } from "../services/adminUser.service.ts";

// GET /admin/users. A blank search is no search.
export const userListQuery = z
  .object({
    q: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((q) => q || undefined),
    banned: z
      .enum(["true", "false"])
      .optional()
      .transform((banned) => (banned === undefined ? undefined : banned === "true")),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .transform(({ q, banned, page, limit }) => ({
    ...(q !== undefined && { q }),
    ...(banned !== undefined && { banned }),
    page,
    limit,
  })) satisfies z.ZodType<UserListQuery>;

// PATCH /admin/users/:id/ban. Refusing the open requests only comes with a block.
export const banBody = z
  .object({
    banned: z.boolean(),
    rejectOpen: z
      .object({
        reason: z.enum(REJECT_REASONS),
        note: z.string().trim().max(LIMITS.NOTE).optional(),
      })
      .optional(),
  })
  .refine((body) => body.banned || !body.rejectOpen, {
    path: ["rejectOpen"],
    message: "only comes with blocking",
  }) satisfies z.ZodType<BanInput>;
