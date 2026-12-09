import crypto from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import userModel from "../model/user.model.ts";
import userRepo, {
  type AdminUserRow,
} from "../repositories/user.repository.ts";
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
    .set(
      "Cookie",
      `accessToken=${createTokenPair({ userId: ADMIN_ID }, publicKey, privateKey).accessToken}`,
    );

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
  const list = vi
    .spyOn(userRepo, "listForAdmin")
    .mockResolvedValue({ users: [row()], total: 1 });
  const res = await signedIn(
    request(app).get(`${API}/users?q=binh&banned=true&page=2`),
  );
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
  const list = vi
    .spyOn(userRepo, "listForAdmin")
    .mockResolvedValue({ users: [], total: 0 });
  await signedIn(request(app).get(`${API}/users?q=%20%20`));
  expect(list).toHaveBeenCalledWith({ page: 1, limit: 50 });
});

test.each([
  ["page=0"],
  ["limit=101"],
  [`q=${"x".repeat(101)}`],
  ["banned=maybe"],
])("%s is a 400", async (query) => {
  const list = vi.spyOn(userRepo, "listForAdmin");
  expect(
    (await signedIn(request(app).get(`${API}/users?${query}`))).status,
  ).toBe(400);
  expect(list).not.toHaveBeenCalled();
});

test("a citizen gets 403", async () => {
  role = "citizen";
  const list = vi.spyOn(userRepo, "listForAdmin");
  expect((await signedIn(request(app).get(`${API}/users`))).status).toBe(403);
  expect(list).not.toHaveBeenCalled();
});
