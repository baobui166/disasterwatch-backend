import type { Request } from "express";
import { expect, test } from "vitest";
import type { Role } from "../model/user.model.ts";
import { requireRole } from "./requireRole.middleware.ts";

const run = (role: Role | null, ...allowed: Role[]) =>
  new Promise<{ status?: number } | undefined>((resolve) => {
    const req = { user: role ? { userId: "u1", role } : undefined } as Request;
    requireRole(...allowed)(req, {} as never, (error?: unknown) =>
      resolve(error as { status?: number } | undefined),
    );
  });

test("an allowed role passes", async () => {
  expect(await run("admin", "admin")).toBeUndefined();
  expect(await run("volunteer", "admin", "volunteer")).toBeUndefined();
});

test("another role is refused with 403", async () => {
  expect((await run("citizen", "admin"))?.status).toBe(403);
});

test("no signed-in caller is refused with 401", async () => {
  expect((await run(null, "admin"))?.status).toBe(401);
});
