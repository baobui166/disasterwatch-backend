import crypto from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import userModel from "../model/user.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import keyTokenService from "../services/keyToken.service.ts";

// No database here: the transaction runs its work once, with no session.
vi.mock("../helper/withTransaction.ts", () => ({
  withTransaction: (work: (ctx: object) => unknown) => work({ session: undefined, after: [] }),
}));

const API = "/api/v1/help-requests";
const USER_ID = new Types.ObjectId().toHexString();
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

// A signed-in citizen, as the browser sends it: the id header and the cookie.
const signedIn = (req: request.Test) =>
  req
    .set("x-client-id", USER_ID)
    .set("Cookie", `accessToken=${createTokenPair({ userId: USER_ID }, publicKey, privateKey).accessToken}`);

const BODY = {
  category: "medical",
  urgency: "medium",
  description: "  Bà ngoại bị ngã, cần thuốc  ",
  contactName: "Trần Thị Mai",
  contactPhone: "+84 912 345 678",
  location: { lat: 16.4637, lng: 107.5909 },
};

const stored = (over: Partial<HelpRequestDoc>): HelpRequestDoc => ({
  _id: new Types.ObjectId(),
  userId: new Types.ObjectId(USER_ID),
  category: "medical",
  urgency: "medium",
  description: "",
  contactName: "",
  contactPhone: "",
  location: { type: "Point", coordinates: [107.5909, 16.4637] },
  publicLocation: { type: "Point", coordinates: [107.594, 16.466] },
  status: "pending",
  assignedTo: null,
  teamId: null,
  assignedBy: null,
  assignedAt: null,
  rejectReason: null,
  duplicateOf: null,
  statusHistory: [],
  createdAt: new Date("2026-12-08T02:00:00Z"),
  updatedAt: new Date("2026-12-08T02:00:00Z"),
  ...over,
});

beforeEach(() => {
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({ _id: "k", publicKey } as never);
  vi.spyOn(userModel, "findById").mockImplementation((() => ({
    select: () => ({ lean: async () => ({ role: "citizen", isBanned: false }) }),
  })) as never);
  vi.spyOn(userRepo, "lockForNewRequest").mockResolvedValue({ phone: "0987654321" } as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("sending needs a session", async () => {
  const res = await request(app).post(API).send(BODY);
  expect(res.status).toBe(401);
});

test("sends a request: trimmed text, one phone format, 201 with the request", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(2);
  const create = vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));

  const res = await signedIn(request(app).post(API)).send(BODY);

  expect(res.status).toBe(201);
  const saved = create.mock.calls[0][0];
  expect(saved.description).toBe("Bà ngoại bị ngã, cần thuốc");
  expect(saved.contactPhone).toBe("0912345678");
  expect(String(saved.userId)).toBe(USER_ID);
  expect(res.body.metadata.request).toMatchObject({
    category: "medical",
    status: "pending",
    contactPhone: "0912345678",
    location: { lat: 16.4637, lng: 107.5909 },
  });
});

test("an account blocked while its request was on the way: nothing is stored, 403", async () => {
  const create = vi.spyOn(helpRequestRepo, "create");
  vi.spyOn(userRepo, "lockForNewRequest").mockResolvedValue({ phone: "0987654321", isBanned: true } as never);

  const res = await signedIn(request(app).post(API)).send(BODY);

  expect(res.status).toBe(403);
  expect(create).not.toHaveBeenCalled();
});

test.each([
  ["a category the form does not offer", { category: "water" }],
  ["an empty description", { description: "   " }],
  ["no name", { contactName: "" }],
  ["a phone that is not Vietnamese", { contactPhone: "12345" }],
  ["a place off the globe", { location: { lat: 95, lng: 107 } }],
])("%s is a 400", async (_, over) => {
  const create = vi.spyOn(helpRequestRepo, "create");
  const res = await signedIn(request(app).post(API)).send({ ...BODY, ...over });
  expect(res.status).toBe(400);
  expect(create).not.toHaveBeenCalled();
});

test("at the limit of open requests: 409 with the code and the limit", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(5);
  const res = await signedIn(request(app).post(API)).send(BODY);
  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "OPEN_REQUESTS_LIMIT", details: { limit: 5 } });
});

test("lists the account's own requests with the open limit", async () => {
  const list = vi
    .spyOn(helpRequestRepo, "listByUser")
    .mockResolvedValue([stored({ status: "verified" }), stored({ status: "completed" })]);

  const res = await signedIn(request(app).get(`${API}/mine`));

  expect(res.status).toBe(200);
  expect(String(list.mock.calls[0][0])).toBe(USER_ID);
  expect(res.body.metadata.openLimit).toBe(5);
  expect(res.body.metadata.requests.map((r: { status: string }) => r.status)).toEqual([
    "verified",
    "completed",
  ]);
});

test("the list needs a session too", async () => {
  expect((await request(app).get(`${API}/mine`)).status).toBe(401);
});

test("cancels the account's own open request and says what it became", async () => {
  const id = new Types.ObjectId();
  const cancel = vi
    .spyOn(helpRequestRepo, "cancelOpen")
    .mockResolvedValue(stored({ _id: id, status: "cancelled" }));

  const res = await signedIn(request(app).patch(`${API}/${id}/cancel`));

  expect(res.status).toBe(200);
  expect(cancel.mock.calls[0][0]).toBe(String(id));
  expect(String(cancel.mock.calls[0][1])).toBe(USER_ID);
  expect(res.body.metadata.request).toMatchObject({ id: String(id), status: "cancelled" });
});

test("a request that is no longer open cannot be cancelled: 409 with its status", async () => {
  vi.spyOn(helpRequestRepo, "cancelOpen").mockResolvedValue(null);
  vi.spyOn(helpRequestRepo, "findByIdForUser").mockResolvedValue(stored({ status: "completed" }));

  const res = await signedIn(request(app).patch(`${API}/${new Types.ObjectId()}/cancel`));

  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "REQUEST_NOT_OPEN", details: { status: "completed" } });
});

test("someone else's request, or none, is a 404", async () => {
  vi.spyOn(helpRequestRepo, "cancelOpen").mockResolvedValue(null);
  vi.spyOn(helpRequestRepo, "findByIdForUser").mockResolvedValue(null);

  const res = await signedIn(request(app).patch(`${API}/${new Types.ObjectId()}/cancel`));

  expect(res.status).toBe(404);
  expect(res.body.code).toBe("REQUEST_NOT_FOUND");
});

test("cancelling checks the id and needs a session", async () => {
  const cancel = vi.spyOn(helpRequestRepo, "cancelOpen");
  expect((await signedIn(request(app).patch(`${API}/not-an-id/cancel`))).status).toBe(400);
  expect((await request(app).patch(`${API}/${new Types.ObjectId()}/cancel`)).status).toBe(401);
  expect(cancel).not.toHaveBeenCalled();
});
