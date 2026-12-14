import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import userModel from "../model/user.model.ts";
import userRepo from "../repositories/user.repository.ts";
import keyTokenService from "../services/keyToken.service.ts";

type FakeUser = Record<string, unknown> & { _id: Types.ObjectId; email: string };
type FakeSession = {
  _id: string;
  user: string;
  publicKey: string;
  privateKey: string;
  refreshToken: string;
  refreshTokensUsed: string[];
};

// The database stands in as two maps, behind the same functions the app calls.
let users: Map<string, FakeUser>;
let sessions: Map<string, FakeSession>;

beforeEach(() => {
  users = new Map();
  sessions = new Map();
  const withoutPassword = (u?: FakeUser) => {
    if (!u) return null;
    const { passwordHash, ...rest } = u;
    return rest;
  };
  const byEmail = (email: string) => [...users.values()].find((u) => u.email === email);

  vi.spyOn(userRepo, "findByEmail").mockImplementation(async (email) => withoutPassword(byEmail(email)) as never);
  vi.spyOn(userRepo, "findByEmailWithPassword").mockImplementation(async (email) => (byEmail(email) ?? null) as never);
  vi.spyOn(userRepo, "findById").mockImplementation(async (id) => withoutPassword(users.get(String(id))) as never);
  vi.spyOn(userRepo, "create").mockImplementation(async (payload) => {
    const user = { role: "citizen", isBanned: false, ...payload, _id: new Types.ObjectId() } as unknown as FakeUser;
    users.set(String(user._id), user);
    return user as never;
  });
  vi.spyOn(userRepo, "updateById").mockImplementation(async (id, update) => {
    const user = users.get(String(id));
    if (user) Object.assign(user, update);
    return withoutPassword(user) as never;
  });
  // `authentication` re-reads the account's status straight from the model.
  vi.spyOn(userModel, "findById").mockImplementation(((id: string) => ({
    select: () => ({ lean: async () => withoutPassword(users.get(String(id))) }),
  })) as never);

  vi.spyOn(keyTokenService, "createKeyToken").mockImplementation(async ({ userId, ...keys }) => {
    const session = { _id: `k-${userId}`, user: String(userId), ...keys, refreshTokensUsed: [] };
    sessions.set(String(userId), session);
    return session as never;
  });
  vi.spyOn(keyTokenService, "findByUserID").mockImplementation(async (id) => (sessions.get(String(id)) ?? null) as never);
  vi.spyOn(keyTokenService, "removeKeyById").mockImplementation(async (id) => {
    for (const [key, s] of sessions) if (s._id === id) sessions.delete(key);
    return {} as never;
  });
  vi.spyOn(keyTokenService, "updateRefreshToken").mockImplementation(
    async ({ userId, oldRefreshToken, newRefreshToken }) => {
      const s = sessions.get(String(userId))!;
      s.refreshToken = newRefreshToken;
      s.refreshTokensUsed = [...s.refreshTokensUsed, oldRefreshToken].slice(-5);
      return s as never;
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const API = "/api/v1/auth";
const NEW_USER = { name: "An", email: "an@example.com", password: "Strong@Pass1", phone: "0912 345 678" };

const cookieValue = (res: request.Response, name: string) => {
  const raw = res.get("Set-Cookie") ?? [];
  const found = raw.find((c) => c.startsWith(`${name}=`));
  return found?.slice(name.length + 1).split(";")[0];
};

test("register → me → refresh → a reused refresh token kills the session", async () => {
  const agent = request.agent(app);
  const reg = await agent.post(`${API}/register`).send(NEW_USER);
  expect(reg.status).toBe(201);
  expect(reg.body.metadata.user.email).toBe(NEW_USER.email);
  expect(reg.body.metadata.user.role).toBe("citizen");
  expect(reg.body.metadata.user.phone).toBe("0912345678");
  expect(reg.body.metadata.user).not.toHaveProperty("passwordHash");
  const id = reg.body.metadata.user._id;
  const oldRefresh = cookieValue(reg, "refreshToken");
  expect(oldRefresh).toBeTruthy();

  const me = await agent.get(`${API}/me`).set("x-client-id", id);
  expect(me.status).toBe(200);
  expect(me.body.metadata.user._id).toBe(id);

  expect((await agent.post(`${API}/refresh-token`).set("x-client-id", id)).status).toBe(200);

  const replay = await request(app)
    .post(`${API}/refresh-token`)
    .set("x-client-id", id)
    .set("Cookie", `refreshToken=${oldRefresh}`);
  expect(replay.status).toBe(403);

  expect((await agent.get(`${API}/me`).set("x-client-id", id)).status).toBe(401);
});

test("login → logout ends the session", async () => {
  await request(app).post(`${API}/register`).send(NEW_USER);
  const agent = request.agent(app);
  const login = await agent.post(`${API}/login`).send({ email: NEW_USER.email, password: NEW_USER.password });
  expect(login.status).toBe(200);
  const id = login.body.metadata.user._id;

  expect((await agent.post(`${API}/logout`).set("x-client-id", id)).status).toBe(200);
  expect((await agent.get(`${API}/me`).set("x-client-id", id)).status).toBe(401);
});

test("login with a wrong password is 401", async () => {
  await request(app).post(`${API}/register`).send(NEW_USER);
  const res = await request(app).post(`${API}/login`).send({ email: NEW_USER.email, password: "Wrong@Pass1" });
  expect(res.status).toBe(401);
  expect(res.body.message).toBe("Invalid email or password");
});

test.each([
  ["post", "/api/v1/auth/signup"],
  ["post", "/api/v1/auth/signin"],
  ["get", "/api/v1/users/me"],
] as const)("the old route %s %s is gone (404)", async (method, path) => {
  const res = await request(app)[method](path).send({});
  expect(res.status).toBe(404);
});
