import crypto from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import userModel from "../model/user.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import teamRepo from "../repositories/team.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import keyTokenService from "../services/keyToken.service.ts";
import adminRouter from "./admin.route.ts";

// Every admin route turns away everyone but a signed-in, unblocked admin
// (project-spec section 13: "Khách và người dân không truy cập được dữ liệu
// admin (đã test)"), before it validates or reads anything.

const API = "/api/v1/admin";
const USER_ID = new Types.ObjectId().toHexString();
const ID = new Types.ObjectId().toHexString();
const keys = () =>
  crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
  });
const { publicKey, privateKey } = keys();
const other = keys();

type Method = "get" | "post" | "patch";

// Every route of the admin router, each with a body it would accept, so a
// refusal can only come from the access check.
const ROUTES: [Method, string, object?][] = [
  ["get", "/help-requests"],
  ["get", `/help-requests/${ID}`],
  ["patch", `/help-requests/${ID}/status`, { from: "pending", to: "verified" }],
  ["patch", `/help-requests/${ID}/assign`, { teamId: null }],
  ["get", "/teams"],
  [
    "post",
    "/teams",
    {
      name: "Đội xuồng Vỹ Dạ",
      leaderPhone: "0905214377",
      base: { lat: 16.47, lng: 107.6 },
      radiusKm: 5,
      categories: ["evacuation"],
    },
  ],
  ["patch", `/teams/${ID}`, { active: false }],
  ["get", "/users"],
  ["patch", `/users/${ID}/ban`, { banned: true }],
  ["get", "/stats"],
];

// The account as the database has it now: `authentication` reads it on every request.
let account: { role: string; isBanned: boolean } | null;

const call = ([method, path, body]: (typeof ROUTES)[number], token?: string) => {
  let req = request(app)[method](`${API}${path}`);
  if (token) req = req.set("x-client-id", USER_ID).set("Cookie", `accessToken=${token}`);
  return body ? req.send(body) : req;
};
const tokenFor = (key = privateKey) => createTokenPair({ userId: USER_ID }, publicKey, key).accessToken;

// Whatever an admin route would read or change goes through these.
const dataCalls = () =>
  [helpRequestRepo, teamRepo, userRepo].flatMap((repo) =>
    Object.values(repo).flatMap((fn) => (vi.isMockFunction(fn) ? fn.mock.calls : [])),
  );

beforeEach(() => {
  account = null;
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({ _id: "k", publicKey } as never);
  vi.spyOn(userModel, "findById").mockImplementation((() => ({
    select: () => ({ lean: async () => account }),
  })) as never);
  type Repo = Record<string, (...args: unknown[]) => unknown>;
  for (const repo of [helpRequestRepo, teamRepo, userRepo] as unknown as Repo[]) {
    for (const name of Object.keys(repo)) {
      vi.spyOn(repo, name).mockRejectedValue(new Error("reached the data"));
    }
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("the table lists every route of the admin router", () => {
  const registered = adminRouter.stack.flatMap((layer) =>
    layer.route
      ? Object.keys((layer.route as unknown as { methods: Record<string, boolean> }).methods).map(
          (method) => `${method} ${layer.route!.path}`,
        )
      : [],
  );
  const listed = ROUTES.map(([method, path]) => `${method} ${path.replace(ID, ":id")}`);
  expect(listed.sort()).toEqual(registered.sort());
});

test.each(ROUTES)("%s %s: a guest gets 401", async (...route) => {
  const res = await call(route);
  expect(res.status).toBe(401);
  expect(dataCalls()).toEqual([]);
});

test.each(ROUTES)("%s %s: a token not signed with the account's key gets 401", async (...route) => {
  account = { role: "admin", isBanned: false };
  const res = await call(route, tokenFor(other.privateKey));
  expect(res.status).toBe(401);
  expect(dataCalls()).toEqual([]);
});

test.each(ROUTES)("%s %s: a citizen or a volunteer gets 403", async (...route) => {
  for (const role of ["citizen", "volunteer"]) {
    account = { role, isBanned: false };
    const res = await call(route, tokenFor());
    expect(res.status, role).toBe(403);
  }
  expect(dataCalls()).toEqual([]);
});

test.each(ROUTES)("%s %s: a blocked admin gets 403", async (...route) => {
  account = { role: "admin", isBanned: true };
  const res = await call(route, tokenFor());
  expect(res.status).toBe(403);
  expect(dataCalls()).toEqual([]);
});

test.each(ROUTES)("%s %s: an admin gets past the check", async (...route) => {
  account = { role: "admin", isBanned: false };
  const res = await call(route, tokenFor());
  // The route's own work starts, and meets the stand-in data layer.
  expect(res.status).toBe(500);
  expect(dataCalls().length).toBeGreaterThan(0);
});
