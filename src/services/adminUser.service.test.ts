import { Types } from "mongoose";
import { afterEach, expect, test, vi } from "vitest";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import type { UserDoc } from "../model/user.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import adminUserService from "./adminUser.service.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

const ADMIN = new Types.ObjectId().toHexString();
const USER = new Types.ObjectId();

const open = (status: "pending" | "verified") =>
  ({ _id: new Types.ObjectId(), userId: USER, status, teamId: null }) as unknown as HelpRequestDoc;

test("each refusal is announced as it happens, so one that fails later loses none", async () => {
  const [a, b] = [open("pending"), open("pending")];
  vi.spyOn(userRepo, "findById").mockResolvedValue({ _id: USER, role: "citizen" } as UserDoc);
  vi.spyOn(userRepo, "setBanned").mockResolvedValue({} as UserDoc);
  vi.spyOn(helpRequestRepo, "listOpenByUser").mockResolvedValue([a, b]);
  vi.spyOn(helpRequestRepo, "transition")
    .mockResolvedValueOnce({ ...a, status: "rejected" })
    .mockRejectedValueOnce(new Error("connection lost"));
  const announced = vi.fn();

  await expect(
    adminUserService.setBan(ADMIN, String(USER), { banned: true, rejectOpen: { reason: "incorrect" } }, announced),
  ).rejects.toThrow("connection lost");

  expect(announced).toHaveBeenCalledTimes(1);
  expect(announced.mock.calls[0][0].doc.status).toBe("rejected");
});

test("a request sent while the refusals ran is refused too", async () => {
  const [a, late] = [open("pending"), open("pending")];
  vi.spyOn(userRepo, "findById").mockResolvedValue({ _id: USER, role: "citizen" } as UserDoc);
  vi.spyOn(userRepo, "setBanned").mockResolvedValue({} as UserDoc);
  vi.spyOn(helpRequestRepo, "listOpenByUser")
    .mockResolvedValueOnce([a])
    .mockResolvedValueOnce([late])
    .mockResolvedValueOnce([]);
  const transition = vi
    .spyOn(helpRequestRepo, "transition")
    .mockImplementation(async (id) => ({ ...(String(id) === String(a._id) ? a : late), status: "rejected" }));
  vi.spyOn(userRepo, "listForAdmin").mockResolvedValue({ users: [{ _id: USER } as never], total: 1 });

  const { rejected } = await adminUserService.setBan(ADMIN, String(USER), {
    banned: true,
    rejectOpen: { reason: "incorrect" },
  });

  expect(transition.mock.calls.map(([id]) => id)).toEqual([String(a._id), String(late._id)]);
  expect(rejected).toHaveLength(2);
});
