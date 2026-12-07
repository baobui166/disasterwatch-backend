import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { connect, disconnect, skip } from "../../testing/db.ts";
import UserModel from "../user.model.ts";
import { migrateUsers } from "./users-8.1.ts";

describe.skipIf(Boolean(skip))("users migration to section 8.1", () => {
  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await UserModel.collection.drop().catch(() => undefined);
    // As the old model stored them, with its unique index on user_email.
    await UserModel.collection.createIndex({ user_email: 1 }, { unique: true });
    await UserModel.collection.insertMany([
      {
        user_email: "an@example.com",
        user_password: "hash-an",
        user_name: "An",
        user_phone: "0901",
        user_avatar: "",
        user_status: "active",
        user_lastLoginAt: new Date("2026-12-01T00:00:00Z"),
      },
      { user_email: "spam@example.com", user_password: "hash-spam", user_name: "Spam", user_status: "blocked" },
    ]);
  });

  test("moves every account to the new names, banned ones banned", async () => {
    expect(await migrateUsers()).toBe(2);

    const an = await UserModel.findOne({ email: "an@example.com" }).select("+passwordHash").lean();
    expect(an).toMatchObject({
      email: "an@example.com",
      passwordHash: "hash-an",
      name: "An",
      phone: "0901",
      role: "citizen",
      isBanned: false,
    });
    expect(an).not.toHaveProperty("user_email");
    expect(an).not.toHaveProperty("user_avatar");
    expect((await UserModel.findOne({ email: "spam@example.com" }).lean())?.isBanned).toBe(true);
  });

  test("leaves a unique index on email, and running again changes nothing", async () => {
    await migrateUsers();
    expect(await migrateUsers()).toBe(0);
    const names = (await UserModel.collection.indexes()).map((i) => i.name);
    expect(names).toContain("email_1");
    expect(names).not.toContain("user_email_1");
    await expect(
      UserModel.create({ email: "an@example.com", passwordHash: "x" }),
    ).rejects.toThrow(/duplicate key/);
  });
});
