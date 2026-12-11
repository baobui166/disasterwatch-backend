import crypto from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import userModel from "../model/user.model.ts";
import helpRequestRepo, { type StatsRow } from "../repositories/helpRequest.repository.ts";
import keyTokenService from "../services/keyToken.service.ts";

const API = "/api/v1/admin";
const ADMIN_ID = new Types.ObjectId().toHexString();
const NOW = new Date("2026-12-09T03:17:00Z"); // 10:17 on 9/12 in Vietnam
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

const EMPTY: StatsRow = {
  total: 0,
  byStatus: {},
  byCategory: {},
  rejectedByReason: {},
  medians: { toVerifiedMs: null, toCompletedMs: null },
  series: [],
};

beforeEach(() => {
  role = "admin";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({ _id: "k", publicKey } as never);
  vi.spyOn(userModel, "findById").mockImplementation((() => ({
    select: () => ({ lean: async () => ({ role, isBanned: false }) }),
  })) as never);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("fills every bucket and keeps a median only where 3 or more were verified", async () => {
  const between = vi.spyOn(helpRequestRepo, "statsBetween").mockResolvedValue({
    total: 7,
    byStatus: { completed: 4, pending: 3 },
    byCategory: { evacuation: 7 },
    rejectedByReason: {},
    medians: { toVerifiedMs: 6000, toCompletedMs: 60_000 },
    series: [
      { start: new Date("2026-12-02T17:00:00Z"), completed: 2, closedOther: 0, open: 0, verified: 2, medianToVerifiedMs: 5000 },
      { start: new Date("2026-12-05T17:00:00Z"), completed: 2, closedOther: 0, open: 3, verified: 3, medianToVerifiedMs: 9000 },
    ],
  });
  const previous = vi.spyOn(helpRequestRepo, "countCreatedBetween").mockResolvedValue(12);

  const res = await signedIn(request(app).get(`${API}/stats?range=7d`));

  expect(res.status).toBe(200);
  const stats = res.body.metadata;
  expect(between).toHaveBeenCalledWith(new Date("2026-12-02T17:00:00Z"), NOW, "day");
  expect(previous).toHaveBeenCalledWith(new Date("2026-11-26T06:43:00Z"), new Date("2026-12-02T17:00:00Z"));
  expect(stats).toMatchObject({
    range: "7d",
    bucket: "day",
    from: "2026-12-02T17:00:00.000Z",
    to: NOW.toISOString(),
    total: 7,
    previousTotal: 12,
    medians: { toVerifiedMs: 6000, toCompletedMs: 60_000 },
  });
  expect(stats.byStatus).toEqual({ pending: 3, verified: 0, completed: 4, rejected: 0, cancelled: 0 });
  expect(stats.byCategory).toEqual({ food: 0, evacuation: 7, medical: 0 });
  expect(Object.values(stats.rejectedByReason)).toEqual([0, 0, 0, 0, 0]);
  expect(stats.series).toHaveLength(7);
  expect(stats.series[0]).toEqual({
    start: "2026-12-02T17:00:00.000Z",
    completed: 2,
    closedOther: 0,
    open: 0,
    medianToVerifiedMs: null,
  });
  expect(stats.series[1]).toEqual({
    start: "2026-12-03T17:00:00.000Z",
    completed: 0,
    closedOther: 0,
    open: 0,
    medianToVerifiedMs: null,
  });
  expect(stats.series[3]).toMatchObject({ start: "2026-12-05T17:00:00.000Z", open: 3, medianToVerifiedMs: 9000 });
});

test("an empty window is zeros, not an error", async () => {
  vi.spyOn(helpRequestRepo, "statsBetween").mockResolvedValue(EMPTY);
  vi.spyOn(helpRequestRepo, "countCreatedBetween").mockResolvedValue(0);

  const res = await signedIn(request(app).get(`${API}/stats`));

  expect(res.status).toBe(200);
  const stats = res.body.metadata;
  expect(stats).toMatchObject({ range: "7d", total: 0, previousTotal: 0 });
  expect(stats.medians).toEqual({ toVerifiedMs: null, toCompletedMs: null });
  expect(stats.series).toHaveLength(7);
  expect(stats.series.every((s: { completed: number; open: number; closedOther: number }) =>
    s.completed + s.open + s.closedOther === 0)).toBe(true);
});

test("24 hours come in hour buckets", async () => {
  const between = vi.spyOn(helpRequestRepo, "statsBetween").mockResolvedValue(EMPTY);
  vi.spyOn(helpRequestRepo, "countCreatedBetween").mockResolvedValue(0);

  const res = await signedIn(request(app).get(`${API}/stats?range=24h`));

  expect(res.body.metadata.series).toHaveLength(24);
  expect(between).toHaveBeenCalledWith(new Date("2026-12-08T04:00:00Z"), NOW, "hour");
});

test.each([["range=1y"], ["range="]])("?%s is refused", async (query) => {
  expect((await signedIn(request(app).get(`${API}/stats?${query}`))).status).toBe(400);
});

test("a citizen gets 403", async () => {
  role = "citizen";
  expect((await signedIn(request(app).get(`${API}/stats`))).status).toBe(403);
});
