import { z } from "zod";
import type { UserListQuery } from "../services/adminUser.service.ts";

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
      .transform((banned) =>
        banned === undefined ? undefined : banned === "true",
      ),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .transform(({ q, banned, page, limit }) => ({
    ...(q !== undefined && { q }),
    ...(banned !== undefined && { banned }),
    page,
    limit,
  })) satisfies z.ZodType<UserListQuery>;
