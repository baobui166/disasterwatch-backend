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
  vi.spyOn(userRepo, "findByIdWithPassword").mockImplementation(async (id) => (users.get(String(id)) ?? null) as never);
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

// Signs up on a fresh agent; returns it with the account's id.
const signedUp = async () => {
  const agent = request.agent(app);
  const reg = await agent.post(`${API}/register`).send(NEW_USER);
  return { agent, id: reg.body.metadata.user._id as string };
};

test("PATCH /me changes the name and phone, never the email", async () => {
  const { agent, id } = await signedUp();
  const res = await agent
    .patch(`${API}/me`)
    .set("x-client-id", id)
    .send({ name: "  Bình  ", phone: "+84 905 111 222", email: "other@example.com" });
  expect(res.status).toBe(200);
  expect(res.body.metadata.user).toMatchObject({
    name: "Bình",
    phone: "0905111222",
    email: NEW_USER.email,
  });
  expect((await agent.get(`${API}/me`).set("x-client-id", id)).body.metadata.user.name).toBe("Bình");
});

test.each([
  ["an empty name", { name: " ", phone: "0905111222" }],
  ["a foreign phone number", { name: "Bình", phone: "+1 555 0100" }],
  ["no phone number", { name: "Bình" }],
])("PATCH /me refuses %s (400)", async (_, body) => {
  const { agent, id } = await signedUp();
  expect((await agent.patch(`${API}/me`).set("x-client-id", id).send(body)).status).toBe(400);
});

test("PATCH /me needs a session (401)", async () => {
  expect((await request(app).patch(`${API}/me`).send({ name: "Bình", phone: "0905111222" })).status).toBe(401);
});

const PROFILE = { name: "An", phone: "0912345678" };

test("a new password is saved with the profile: this device stays signed in, the others are signed out", async () => {
  const { agent, id } = await signedUp();
  const other = request.agent(app);
  await other.post(`${API}/login`).send({ email: NEW_USER.email, password: NEW_USER.password });
  // The login above replaced the session; sign this agent in again so both
  // stand for devices that were signed in before the change.
  await agent.post(`${API}/login`).send({ email: NEW_USER.email, password: NEW_USER.password });

  const res = await agent
    .patch(`${API}/me`)
    .set("x-client-id", id)
    .send({ name: "Bình", phone: "0905111222", currentPassword: NEW_USER.password, newPassword: "Newer#Pass2" });
  expect(res.status).toBe(200);
  expect(res.body.metadata.user).toMatchObject({ name: "Bình", phone: "0905111222" });
  expect(res.body.metadata.user).not.toHaveProperty("passwordHash");
  expect(cookieValue(res, "accessToken")).toBeTruthy();

  expect((await agent.get(`${API}/me`).set("x-client-id", id)).status).toBe(200);
  expect((await other.get(`${API}/me`).set("x-client-id", id)).status).toBe(401);

  const oldLogin = await request(app).post(`${API}/login`).send({ email: NEW_USER.email, password: NEW_USER.password });
  expect(oldLogin.status).toBe(401);
  const newLogin = await request(app).post(`${API}/login`).send({ email: NEW_USER.email, password: "Newer#Pass2" });
  expect(newLogin.status).toBe(200);
});

test("saving only the name and phone keeps the session as it is (no new cookies)", async () => {
  const { agent, id } = await signedUp();
  const res = await agent.patch(`${API}/me`).set("x-client-id", id).send({ name: "Bình", phone: "0905111222" });
  expect(res.status).toBe(200);
  expect(cookieValue(res, "accessToken")).toBeUndefined();
});

test.each([
  ["a wrong current password", { currentPassword: "Wrong@Pass1", newPassword: "Newer#Pass2" }, { code: "WRONG_PASSWORD" }],
  ["the same password again", { currentPassword: NEW_USER.password, newPassword: NEW_USER.password }, { code: "SAME_PASSWORD" }],
  ["a weak new password", { currentPassword: NEW_USER.password, newPassword: "alllowercase" }, { message: "Password must include a lowercase letter, an uppercase letter, a number and a symbol" }],
  ["a new password with the email in it", { currentPassword: NEW_USER.password, newPassword: "An@example.com1" }, { message: "Password must not contain your email" }],
  ["a new password shorter than 8", { currentPassword: NEW_USER.password, newPassword: "Ab1@xyz" }, {}],
  ["a new password longer than 100", { currentPassword: NEW_USER.password, newPassword: `Aa1@${"x".repeat(97)}` }, {}],
  ["a new password without the current one", { newPassword: "Newer#Pass2" }, {}],
  ["a current password without a new one", { currentPassword: NEW_USER.password }, {}],
])("PATCH /me refuses %s (400), saves nothing and keeps the session", async (_, password, expected) => {
  const { agent, id } = await signedUp();
  const res = await agent
    .patch(`${API}/me`)
    .set("x-client-id", id)
    .send({ name: "Bình", phone: "0905111222", ...password });
  expect(res.status).toBe(400);
  expect(res.body).toMatchObject(expected);
  const me = await agent.get(`${API}/me`).set("x-client-id", id);
  expect(me.status).toBe(200);
  expect(me.body.metadata.user.name).toBe(NEW_USER.name);
});

test("saves with a password are limited to 10 failures per account; plain saves are not counted", async () => {
  const { agent, id } = await signedUp();
  const wrong = { ...PROFILE, currentPassword: "Wrong@Pass1", newPassword: "Newer#Pass2" };
  for (let i = 0; i < 10; i++) {
    await agent.patch(`${API}/me`).set("x-client-id", id).send(wrong);
  }
  expect((await agent.patch(`${API}/me`).set("x-client-id", id).send(wrong)).status).toBe(429);
  expect((await agent.patch(`${API}/me`).set("x-client-id", id).send(PROFILE)).status).toBe(200);
});
