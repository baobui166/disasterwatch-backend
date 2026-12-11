import crypto from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import userModel, { type UserDoc } from "../model/user.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import userRepo, { type AdminUserRow } from "../repositories/user.repository.ts";
import keyTokenService from "../services/keyToken.service.ts";

const API = "/api/v1/admin";
const ADMIN_ID = new Types.ObjectId().toHexString();
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

let role = "admin";
const signedIn = (req: request.Test) =>
  req
    .set("x-client-id", ADMIN_ID)
    .set("Cookie", `accessToken=${createTokenPair({ userId: ADMIN_ID }, publicKey, privateKey).accessToken}`);

const VIET = new Types.ObjectId();
const row = (over: Partial<AdminUserRow> = {}): AdminUserRow => ({
  _id: VIET,
  name: "Trần Quốc Việt",
  email: "viet.tq@example.com",
  phone: "0911204518",
  role: "citizen",
  isBanned: false,
  lastLoginAt: new Date("2026-12-08T15:14:00Z"),
  createdAt: new Date("2026-11-30T00:00:00Z"),
  counts: { total: 7, open: 2, rejected: 5 },
  ...over,
});

beforeEach(() => {
  role = "admin";
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({
    _id: "k",
    publicKey,
  } as never);
  vi.spyOn(userModel, "findById").mockImplementation((() => ({
    select: () => ({ lean: async () => ({ role, isBanned: false }) }),
  })) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("admins list users, filtered and paged", async () => {
  const list = vi.spyOn(userRepo, "listForAdmin").mockResolvedValue({ users: [row()], total: 1 });
  vi.spyOn(userRepo, "countAccounts").mockResolvedValue({ total: 1284, banned: 3 });
  const res = await signedIn(request(app).get(`${API}/users?q=binh&banned=true&page=2`));
  expect(res.status).toBe(200);
  expect(list).toHaveBeenCalledWith({
    q: "binh",
    banned: true,
    page: 2,
    limit: 50,
  });
  expect(res.body.metadata).toMatchObject({
    total: 1,
    page: 2,
    // Every account, whatever the filter.
    accounts: { total: 1284, banned: 3 },
    users: [
      {
        id: String(VIET),
        name: "Trần Quốc Việt",
        isBanned: false,
        counts: { open: 2, rejected: 5 },
      },
    ],
  });
  expect(res.body.metadata.users[0]).not.toHaveProperty("_id");
});

test("an empty search is no search", async () => {
  const list = vi.spyOn(userRepo, "listForAdmin").mockResolvedValue({ users: [], total: 0 });
  vi.spyOn(userRepo, "countAccounts").mockResolvedValue({ total: 0, banned: 0 });
  await signedIn(request(app).get(`${API}/users?q=%20%20`));
  expect(list).toHaveBeenCalledWith({ page: 1, limit: 50 });
});

test.each([["page=0"], ["limit=101"], [`q=${"x".repeat(101)}`], ["banned=maybe"]])(
  "%s is a 400",
  async (query) => {
    const list = vi.spyOn(userRepo, "listForAdmin");
    expect((await signedIn(request(app).get(`${API}/users?${query}`))).status).toBe(400);
    expect(list).not.toHaveBeenCalled();
  },
);

test("a citizen gets 403", async () => {
  role = "citizen";
  const list = vi.spyOn(userRepo, "listForAdmin");
  expect((await signedIn(request(app).get(`${API}/users`))).status).toBe(403);
  expect(list).not.toHaveBeenCalled();
});

const USER = String(VIET);
const citizen = (over: Partial<UserDoc> = {}) =>
  ({
    _id: VIET,
    name: "Trần Quốc Việt",
    email: "viet.tq@example.com",
    phone: "0911204518",
    role: "citizen",
    isBanned: false,
    ...over,
  }) as UserDoc;

const stored = (over: Partial<HelpRequestDoc> = {}): HelpRequestDoc => ({
  _id: new Types.ObjectId(),
  userId: VIET,
  category: "food",
  urgency: "medium",
  description: "Cần nước uống",
  contactName: "Việt",
  contactPhone: "0911204518",
  location: { type: "Point", coordinates: [107.6083, 16.4721] },
  publicLocation: { type: "Point", coordinates: [107.61, 16.475] },
  status: "pending",
  assignedTo: null,
  teamId: null,
  assignedBy: null,
  assignedAt: null,
  rejectReason: null,
  duplicateOf: null,
  statusHistory: [{ status: "pending", by: VIET, at: new Date("2026-12-08T00:05:00Z") }],
  createdAt: new Date("2026-12-08T00:05:00Z"),
  updatedAt: new Date("2026-12-08T00:05:00Z"),
  ...over,
});

const ban = (body: object, id = USER) => signedIn(request(app).patch(`${API}/users/${id}/ban`)).send(body);

test("blocks and refuses each open request, skipping one that moved on", async () => {
  const [a, b] = [stored(), stored({ status: "verified" })];
  vi.spyOn(userRepo, "findById").mockResolvedValue(citizen());
  const setBanned = vi.spyOn(userRepo, "setBanned").mockResolvedValue(citizen({ isBanned: true }));
  vi.spyOn(helpRequestRepo, "listOpenByUser").mockResolvedValueOnce([a, b]).mockResolvedValueOnce([]);
  const transition = vi
    .spyOn(helpRequestRepo, "transition")
    .mockResolvedValueOnce({ ...a, status: "rejected" })
    .mockResolvedValueOnce(null); // b was cancelled meanwhile
  const reread = row({ isBanned: true, counts: { total: 7, open: 1, rejected: 6 } });
  const list = vi.spyOn(userRepo, "listForAdmin").mockResolvedValue({ users: [reread], total: 1 });

  const res = await ban({ banned: true, rejectOpen: { reason: "incorrect", note: " spam " } });

  expect(res.status).toBe(200);
  expect(res.body.metadata.rejected).toBe(1);
  expect(res.body.metadata.user).toMatchObject({ id: USER, isBanned: true, counts: { rejected: 6 } });
  expect(setBanned).toHaveBeenCalledWith(USER, true);
  expect(transition.mock.calls.map(([id, from]) => [String(id), from])).toEqual([
    [String(a._id), "pending"],
    [String(b._id), "verified"],
  ]);
  expect(transition.mock.calls[0][2]).toMatchObject({
    status: "rejected",
    reason: "incorrect",
    note: "spam",
    by: new Types.ObjectId(ADMIN_ID),
  });
  expect(transition.mock.calls[0][3]).toEqual({ rejectReason: "incorrect" });
  expect(list).toHaveBeenCalledWith({ userId: USER, page: 1, limit: 1 });
});

test("blocking alone leaves the open requests as they are", async () => {
  vi.spyOn(userRepo, "findById").mockResolvedValue(citizen());
  vi.spyOn(userRepo, "setBanned").mockResolvedValue(citizen({ isBanned: true }));
  const open = vi.spyOn(helpRequestRepo, "listOpenByUser");
  const transition = vi.spyOn(helpRequestRepo, "transition");
  vi.spyOn(userRepo, "listForAdmin").mockResolvedValue({ users: [row({ isBanned: true })], total: 1 });

  const res = await ban({ banned: true });

  expect(res.status).toBe(200);
  expect(res.body.metadata.rejected).toBe(0);
  expect(open).not.toHaveBeenCalled();
  expect(transition).not.toHaveBeenCalled();
});

test("unblocks", async () => {
  vi.spyOn(userRepo, "findById").mockResolvedValue(citizen({ isBanned: true }));
  const setBanned = vi.spyOn(userRepo, "setBanned").mockResolvedValue(citizen());
  vi.spyOn(userRepo, "listForAdmin").mockResolvedValue({ users: [row()], total: 1 });

  const res = await ban({ banned: false });

  expect(res.status).toBe(200);
  expect(setBanned).toHaveBeenCalledWith(USER, false);
  expect(res.body.metadata.user.isBanned).toBe(false);
});

test.each([
  ["blocking an admin", { banned: true }, { role: "admin" as const }, USER],
  ["unblocking an admin", { banned: false }, { role: "admin" as const }, USER],
  ["blocking oneself", { banned: true }, { _id: new Types.ObjectId(ADMIN_ID) }, ADMIN_ID],
])("%s is a 400 CANNOT_BAN_ADMIN", async (_, body, over, id) => {
  vi.spyOn(userRepo, "findById").mockResolvedValue(citizen(over));
  const setBanned = vi.spyOn(userRepo, "setBanned");

  const res = await ban(body, id);

  expect(res.status).toBe(400);
  expect(res.body.code).toBe("CANNOT_BAN_ADMIN");
  expect(setBanned).not.toHaveBeenCalled();
});

test("an unknown user is a 404 USER_NOT_FOUND", async () => {
  vi.spyOn(userRepo, "findById").mockResolvedValue(null);
  const setBanned = vi.spyOn(userRepo, "setBanned");

  const res = await ban({ banned: true });

  expect(res.status).toBe(404);
  expect(res.body.code).toBe("USER_NOT_FOUND");
  expect(setBanned).not.toHaveBeenCalled();
});

test.each([
  ["a refusal with unblocking", { banned: false, rejectOpen: { reason: "incorrect" } }, USER],
  ["an unknown reason", { banned: true, rejectOpen: { reason: "spam" } }, USER],
  ["a note over 500", { banned: true, rejectOpen: { reason: "incorrect", note: "x".repeat(501) } }, USER],
  ["no banned flag", {}, USER],
  ["a malformed id", { banned: true }, "nope"],
])("%s is a 400", async (_, body, id) => {
  const findById = vi.spyOn(userRepo, "findById");
  expect((await ban(body, id)).status).toBe(400);
  expect(findById).not.toHaveBeenCalled();
});
