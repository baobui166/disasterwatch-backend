import { Types } from "mongoose";
import { afterEach, expect, test, vi } from "vitest";
import userRepo from "../repositories/user.repository.ts";
import userService from "./user.service.ts";

afterEach(() => vi.restoreAllMocks());

test("setRole matches the email as stored, trimmed and in lower case", async () => {
  const set = vi.spyOn(userRepo, "setRoleByEmail").mockResolvedValue({
    _id: new Types.ObjectId(),
    email: "lan@example.com",
    name: "Lan",
    phone: "",
    role: "admin",
  } as never);

  const user = await userService.setRole("  Lan@Example.com ", "admin");
  expect(set).toHaveBeenCalledWith("lan@example.com", "admin");
  expect(user).toMatchObject({ email: "lan@example.com", role: "admin" });
  expect(user).not.toHaveProperty("passwordHash");
});

test("setRole says so when there is no such account", async () => {
  vi.spyOn(userRepo, "setRoleByEmail").mockResolvedValue(null);
  await expect(userService.setRole("nobody@example.com", "admin")).rejects.toThrow(/No account/);
});
