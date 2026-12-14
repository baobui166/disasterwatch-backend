import crypto from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import type { TeamDoc } from "../model/team.model.ts";
import userModel from "../model/user.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import teamRepo from "../repositories/team.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import keyTokenService from "../services/keyToken.service.ts";

const API = "/api/v1/admin";
const ADMIN_ID = new Types.ObjectId().toHexString();
const SENDER_ID = new Types.ObjectId();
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

const stored = (over: Partial<HelpRequestDoc> = {}): HelpRequestDoc => ({
  _id: new Types.ObjectId(),
  userId: SENDER_ID,
  category: "evacuation",
  urgency: "high",
  description: "Nước lên gần tới mái",
  contactName: "Lê Thị Hoa",
  contactPhone: "0912345678",
  location: { type: "Point", coordinates: [107.6083, 16.4721] },
  publicLocation: { type: "Point", coordinates: [107.61, 16.475] },
  status: "pending",
  assignedTo: null,
  teamId: null,
  assignedBy: null,
  assignedAt: null,
  rejectReason: null,
  duplicateOf: null,
  statusHistory: [{ status: "pending", by: SENDER_ID, at: new Date("2026-12-08T00:05:00Z") }],
  createdAt: new Date("2026-12-08T00:05:00Z"),
  updatedAt: new Date("2026-12-08T00:05:00Z"),
  ...over,
});

const aTeam = (over: Partial<TeamDoc> = {}): TeamDoc => ({
  _id: new Types.ObjectId(),
  name: "Đội cứu hộ Vỹ Dạ",
  leaderPhone: "0905214377",
  base: { type: "Point", coordinates: [107.62, 16.46] },
  radiusKm: 5,
  categories: ["evacuation", "medical"],
  active: true,
  createdBy: new Types.ObjectId(ADMIN_ID),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

beforeEach(() => {
  role = "admin";
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({ _id: "k", publicKey } as never);
  vi.spyOn(userModel, "findById").mockImplementation((() => ({
    select: () => ({ lean: async () => ({ role, isBanned: false }) }),
  })) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("admins only: a guest gets 401, a citizen 403", async () => {
  expect((await request(app).get(`${API}/help-requests`)).status).toBe(401);
  role = "citizen";
  const list = vi.spyOn(helpRequestRepo, "listOpen");
  expect((await signedIn(request(app).get(`${API}/help-requests`))).status).toBe(403);
  expect(list).not.toHaveBeenCalled();
});

test("lists every open request in the admins' view", async () => {
  vi.spyOn(helpRequestRepo, "listOpen").mockResolvedValue([stored()]);
  const res = await signedIn(request(app).get(`${API}/help-requests`));
  expect(res.status).toBe(200);
  expect(res.body.metadata.truncated).toBe(false);
  expect(res.body.metadata.requests[0]).toMatchObject({
    senderId: String(SENDER_ID),
    contactPhone: "0912345678",
    teamId: null,
    statusHistory: [{ status: "pending", by: String(SENDER_ID), note: null }],
  });
});

test("closed requests come a page at a time with a cursor", async () => {
  const docs = [stored({ status: "completed" }), stored({ status: "rejected" }), stored({ status: "cancelled" })];
  const listClosed = vi.spyOn(helpRequestRepo, "listClosed").mockResolvedValue(docs);
  const res = await signedIn(request(app).get(`${API}/help-requests?scope=closed&limit=2&category=food`));
  expect(res.status).toBe(200);
  expect(listClosed.mock.calls[0][0]).toMatchObject({ category: "food", limit: 3 });
  expect(res.body.metadata.requests).toHaveLength(2);
  expect(res.body.metadata.nextCursor).toBe(String(docs[1]._id));
});

test("a bad query is a 400", async () => {
  expect((await signedIn(request(app).get(`${API}/help-requests?scope=all`))).status).toBe(400);
  expect((await signedIn(request(app).get(`${API}/help-requests?cursor=abc`))).status).toBe(400);
  // Filters and paging are for closed requests: the open list would ignore them.
  expect((await signedIn(request(app).get(`${API}/help-requests?category=food`))).status).toBe(400);
  expect((await signedIn(request(app).get(`${API}/help-requests?scope=open&limit=5`))).status).toBe(400);
});

test("the detail brings the sender, nearby requests, names and a suggested team", async () => {
  const doc = stored();
  const vyDa = { ...aTeam(), distanceM: 2104.6 };
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(doc);
  vi.spyOn(userRepo, "findById").mockResolvedValue({
    _id: SENDER_ID,
    name: "Nguyễn Văn Bình",
    email: "binh@example.com",
    phone: "0987654321",
    role: "citizen",
    isBanned: false,
  } as never);
  vi.spyOn(helpRequestRepo, "countsByUser").mockResolvedValue({ total: 3, open: 1, rejected: 0 });
  vi.spyOn(helpRequestRepo, "findNearbyOpen").mockResolvedValue([{ ...stored(), distanceM: 119.6 }]);
  vi.spyOn(userRepo, "findNamesByIds").mockResolvedValue({ [String(SENDER_ID)]: "Nguyễn Văn Bình" });
  vi.spyOn(teamRepo, "findCovering").mockResolvedValue([vyDa]);
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map());

  const res = await signedIn(request(app).get(`${API}/help-requests/${doc._id}`));

  expect(res.status).toBe(200);
  const { sender, nearby, actors, teams } = res.body.metadata;
  expect(sender).toMatchObject({ name: "Nguyễn Văn Bình", role: "citizen", counts: { total: 3, rejected: 0 } });
  expect(nearby[0].distanceM).toBe(120);
  expect(actors[String(SENDER_ID)]).toBe("Nguyễn Văn Bình");
  expect(teams).toMatchObject({
    suggestedId: String(vyDa._id),
    options: [{ distanceM: 2105, team: { name: "Đội cứu hộ Vỹ Dạ", openCount: 0 } }],
  });
});

test("a request does not count against the team it already has", async () => {
  const kept = { ...aTeam(), distanceM: 900 };
  const doc = stored({ teamId: kept._id });
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(doc);
  vi.spyOn(userRepo, "findById").mockResolvedValue(null);
  vi.spyOn(helpRequestRepo, "countsByUser").mockResolvedValue({ total: 1, open: 1, rejected: 0 });
  vi.spyOn(helpRequestRepo, "findNearbyOpen").mockResolvedValue([]);
  vi.spyOn(userRepo, "findNamesByIds").mockResolvedValue({});
  vi.spyOn(teamRepo, "findCovering").mockResolvedValue([kept]);
  // Its one open request is this one.
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map([[String(kept._id), 1]]));

  const res = await signedIn(request(app).get(`${API}/help-requests/${doc._id}`));

  expect(res.body.metadata.teams).toMatchObject({ suggestedId: String(kept._id), none: null });
});

test("an id in capitals is a 400, not another spelling of the same id", async () => {
  const id = String(new Types.ObjectId()).toUpperCase();
  const findById = vi.spyOn(helpRequestRepo, "findById");
  const res = await signedIn(request(app).get(`${API}/help-requests/${id}`));
  expect(res.status).toBe(400);
  expect(res.body.message).toBe("id: Invalid id");
  expect(findById).not.toHaveBeenCalled();
});

test("an unknown request is a 404 with its code", async () => {
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(null);
  const res = await signedIn(request(app).get(`${API}/help-requests/${new Types.ObjectId()}`));
  expect(res.status).toBe(404);
  expect(res.body.code).toBe("REQUEST_NOT_FOUND");
});

test("verifies and sends a team in one step, with who did it and the note", async () => {
  const doc = stored();
  const team = aTeam();
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(doc);
  vi.spyOn(teamRepo, "findById").mockResolvedValue(team);
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map());
  const transition = vi
    .spyOn(helpRequestRepo, "transition")
    .mockImplementation(async (_id, _from, change, changes) =>
      stored({ _id: doc._id, status: change.status, ...changes }),
    );

  const res = await signedIn(request(app).patch(`${API}/help-requests/${doc._id}/status`)).send({
    from: "pending",
    to: "verified",
    teamId: String(team._id),
    note: "  Đã gọi chị Hoa, cần xuồng  ",
  });

  expect(res.status).toBe(200);
  const [id, from, change, changes] = transition.mock.calls[0];
  expect([id, from]).toEqual([String(doc._id), "pending"]);
  expect(change).toMatchObject({ status: "verified", note: "Đã gọi chị Hoa, cần xuồng" });
  expect(String(change.by)).toBe(ADMIN_ID);
  expect(String(changes?.teamId)).toBe(String(team._id));
  expect(String(changes?.assignedBy)).toBe(ADMIN_ID);
  expect(res.body.metadata.request).toMatchObject({ status: "verified", teamId: String(team._id) });
});

test("a team busy with another request cannot be sent: 409 TEAM_UNAVAILABLE", async () => {
  const team = aTeam();
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(stored());
  vi.spyOn(teamRepo, "findById").mockResolvedValue(team);
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map([[String(team._id), 1]]));
  const transition = vi.spyOn(helpRequestRepo, "transition");

  const res = await signedIn(request(app).patch(`${API}/help-requests/${new Types.ObjectId()}/status`)).send({
    from: "pending",
    to: "verified",
    teamId: String(team._id),
  });

  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "TEAM_UNAVAILABLE", details: { reason: "busy" } });
  expect(transition).not.toHaveBeenCalled();
});

test("a team another admin sent elsewhere a moment ago: the database refuses, 409 busy", async () => {
  const team = aTeam();
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(stored());
  vi.spyOn(teamRepo, "findById").mockResolvedValue(team);
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map());
  const refused = Object.assign(new Error("E11000 duplicate key error index: one_open_request_per_team"), {
    code: 11000,
  });
  vi.spyOn(helpRequestRepo, "transition").mockRejectedValue(refused);
  vi.spyOn(helpRequestRepo, "assignOpen").mockRejectedValue(refused);
  const id = new Types.ObjectId();

  const verify = await signedIn(request(app).patch(`${API}/help-requests/${id}/status`)).send({
    from: "pending",
    to: "verified",
    teamId: String(team._id),
  });
  const assign = await signedIn(request(app).patch(`${API}/help-requests/${id}/assign`)).send({
    teamId: String(team._id),
  });

  for (const res of [verify, assign]) {
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "TEAM_UNAVAILABLE", details: { reason: "busy" } });
  }
});

test("refuses with a reason the sender will see", async () => {
  const doc = stored();
  const original = new Types.ObjectId();
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(doc);
  const transition = vi
    .spyOn(helpRequestRepo, "transition")
    .mockImplementation(async (_id, _from, change, changes) => stored({ status: change.status, ...changes }));

  const res = await signedIn(request(app).patch(`${API}/help-requests/${doc._id}/status`)).send({
    from: "pending",
    to: "rejected",
    reason: "duplicate",
    duplicateOf: String(original),
  });

  expect(res.status).toBe(200);
  const [, , change, changes] = transition.mock.calls[0];
  expect(change).toMatchObject({ status: "rejected", reason: "duplicate" });
  expect(changes).toMatchObject({ rejectReason: "duplicate" });
  expect(String(changes?.duplicateOf)).toBe(String(original));
});

test.each([
  ["refusing without a reason", { from: "pending", to: "rejected" }],
  ["a reason without refusing", { from: "pending", to: "verified", reason: "incorrect" }],
  ["a team when finishing", { from: "verified", to: "completed", teamId: String(new Types.ObjectId()) }],
  ["a duplicate link with another reason", { from: "pending", to: "rejected", reason: "incorrect", duplicateOf: String(new Types.ObjectId()) }],
  ["cancelling, which is the sender's", { from: "pending", to: "cancelled" }],
  ["a note longer than 500", { from: "pending", to: "verified", note: "x".repeat(501) }],
])("%s is a 400", async (_, body) => {
  const transition = vi.spyOn(helpRequestRepo, "transition");
  const res = await signedIn(request(app).patch(`${API}/help-requests/${new Types.ObjectId()}/status`)).send(body);
  expect(res.status).toBe(400);
  expect(transition).not.toHaveBeenCalled();
});

test("a duplicate of itself, or of no request, is a 400", async () => {
  const doc = stored();
  const transition = vi.spyOn(helpRequestRepo, "transition");
  vi.spyOn(helpRequestRepo, "findById").mockImplementation(async (id) => (String(id) === String(doc._id) ? doc : null));
  const refuse = (duplicateOf: string) =>
    signedIn(request(app).patch(`${API}/help-requests/${doc._id}/status`)).send({
      from: "pending",
      to: "rejected",
      reason: "duplicate",
      duplicateOf,
    });

  expect((await refuse(String(doc._id))).status).toBe(400);
  expect((await refuse(String(new Types.ObjectId()))).status).toBe(400);
  expect(transition).not.toHaveBeenCalled();
});

test("a move the lifecycle does not allow is a 400 TRANSITION_NOT_ALLOWED", async () => {
  const res = await signedIn(request(app).patch(`${API}/help-requests/${new Types.ObjectId()}/status`)).send({
    from: "pending",
    to: "completed",
  });
  expect(res.status).toBe(400);
  expect(res.body).toMatchObject({ code: "TRANSITION_NOT_ALLOWED", details: { from: "pending", to: "completed" } });
});

test("a request someone else moved first: 409 with what it is now", async () => {
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(stored({ status: "cancelled" }));
  const transition = vi.spyOn(helpRequestRepo, "transition");
  const res = await signedIn(request(app).patch(`${API}/help-requests/${new Types.ObjectId()}/status`)).send({
    from: "pending",
    to: "verified",
  });
  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "REQUEST_STATUS_CHANGED", details: { status: "cancelled" } });
  expect(transition).not.toHaveBeenCalled();
});

test("losing the race at the write is the same 409", async () => {
  vi.spyOn(helpRequestRepo, "findById")
    .mockResolvedValueOnce(stored())
    .mockResolvedValueOnce(stored({ status: "verified" }));
  vi.spyOn(helpRequestRepo, "transition").mockResolvedValue(null);
  const res = await signedIn(request(app).patch(`${API}/help-requests/${new Types.ObjectId()}/status`)).send({
    from: "pending",
    to: "rejected",
    reason: "unreachable",
  });
  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "REQUEST_STATUS_CHANGED", details: { status: "verified" } });
});

test("sends another team, or none, to an open request", async () => {
  const doc = stored({ status: "verified" });
  const team = aTeam();
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(doc);
  vi.spyOn(teamRepo, "findById").mockResolvedValue(team);
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map());
  const assign = vi
    .spyOn(helpRequestRepo, "assignOpen")
    .mockImplementation(async (_id, teamId) => stored({ status: "verified", teamId }));

  const res = await signedIn(request(app).patch(`${API}/help-requests/${doc._id}/assign`)).send({
    teamId: String(team._id),
  });
  expect(res.status).toBe(200);
  expect(String(assign.mock.calls[0][1])).toBe(String(team._id));
  expect(res.body.metadata.request.teamId).toBe(String(team._id));

  const none = await signedIn(request(app).patch(`${API}/help-requests/${doc._id}/assign`)).send({ teamId: null });
  expect(none.status).toBe(200);
  expect(assign.mock.calls[1][1]).toBeNull();
});

test("a closed request takes no team: 409 REQUEST_NOT_OPEN", async () => {
  vi.spyOn(helpRequestRepo, "findById").mockResolvedValue(stored({ status: "completed" }));
  const res = await signedIn(request(app).patch(`${API}/help-requests/${new Types.ObjectId()}/assign`)).send({
    teamId: null,
  });
  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "REQUEST_NOT_OPEN", details: { status: "completed" } });
});

const TEAM_BODY = {
  name: "  Đội xuồng Hương Thủy ",
  leaderPhone: "+84 942 770 951",
  base: { lat: 16.41, lng: 107.69 },
  radiusKm: 10,
  categories: ["evacuation", "evacuation"],
};

test("adds a team: trimmed name, one phone format, no repeated needs, active", async () => {
  const create = vi.spyOn(teamRepo, "create").mockImplementation(async (p) => aTeam(p));
  const res = await signedIn(request(app).post(`${API}/teams`)).send(TEAM_BODY);
  expect(res.status).toBe(201);
  expect(create.mock.calls[0][0]).toMatchObject({
    name: "Đội xuồng Hương Thủy",
    leaderPhone: "0942770951",
    base: { type: "Point", coordinates: [107.69, 16.41] },
    categories: ["evacuation"],
    active: true,
  });
  expect(res.body.metadata.team).toMatchObject({ base: { lat: 16.41, lng: 107.69 }, openCount: 0 });
});

test.each([
  ["no needs", { categories: [] }],
  ["a need the app does not have", { categories: ["water"] }],
  ["a radius of 0", { radiusKm: 0 }],
  ["a phone that is not Vietnamese", { leaderPhone: "12345" }],
])("a team with %s is a 400", async (_, over) => {
  const create = vi.spyOn(teamRepo, "create");
  const res = await signedIn(request(app).post(`${API}/teams`)).send({ ...TEAM_BODY, ...over });
  expect(res.status).toBe(400);
  expect(create).not.toHaveBeenCalled();
});

test("edits only what is sent; an unknown team is a 404", async () => {
  const team = aTeam({ active: false });
  const update = vi.spyOn(teamRepo, "updateById").mockResolvedValue(team);
  vi.spyOn(helpRequestRepo, "countOpenByTeam").mockResolvedValue(new Map());
  const res = await signedIn(request(app).patch(`${API}/teams/${team._id}`)).send({ active: false });
  expect(res.status).toBe(200);
  expect(update.mock.calls[0][1]).toEqual({ active: false });

  update.mockResolvedValue(null);
  const missing = await signedIn(request(app).patch(`${API}/teams/${new Types.ObjectId()}`)).send({ radiusKm: 4 });
  expect(missing.status).toBe(404);
  expect(missing.body.code).toBe("TEAM_NOT_FOUND");

  expect((await signedIn(request(app).patch(`${API}/teams/${team._id}`)).send({})).status).toBe(400);
});
