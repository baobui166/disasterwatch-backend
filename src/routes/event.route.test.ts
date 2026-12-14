import { Types } from "mongoose";
import request from "supertest";
import { beforeEach, expect, test, vi } from "vitest";
import app from "../app.ts";
import type { DisasterEventDoc } from "../model/disasterEvent.model.ts";
import eventRepo from "../repositories/disasterEvent.repository.ts";
import statusRepo from "../repositories/syncStatus.repository.ts";

const doc = (over: Partial<DisasterEventDoc> = {}): DisasterEventDoc => ({
  _id: new Types.ObjectId(),
  source: "gdacs",
  externalId: "TC-1",
  type: "cyclone",
  alertLevel: "red",
  title: "Typhoon",
  location: { type: "Point", coordinates: [110, 15] },
  zones: [{ level: "red", label: "120 km/h", geometry: { type: "Polygon", coordinates: [[[110, 15], [111, 15], [111, 16], [110, 15]]] } }],
  startedAt: new Date("2026-11-19T00:00:00Z"),
  sourceUpdatedAt: new Date("2026-11-19T06:00:00Z"),
  fetchedAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
});

test("lists events with the filter, as DTOs, cacheable for a minute", async () => {
  const list = vi.spyOn(eventRepo, "list").mockResolvedValue([doc()]);
  const res = await request(app).get("/api/v1/events?type=flood");

  expect(res.status).toBe(200);
  expect(list).toHaveBeenCalledWith(expect.objectContaining({ types: ["flood"] }), 501);
  expect(res.headers["cache-control"]).toBe("public, max-age=60");
  expect(res.body.metadata.truncated).toBe(false);
  const [event] = res.body.metadata.events;
  expect(typeof event.id).toBe("string");
  expect(event.zones).toHaveLength(1);
  expect(event.description).toBeNull();
  expect(event).not.toHaveProperty("_id");
});

test("more than 500 matches: 500 events and truncated", async () => {
  vi.spyOn(eventRepo, "list").mockResolvedValue(Array.from({ length: 501 }, () => doc()));
  const res = await request(app).get("/api/v1/events");
  expect(res.body.metadata.events).toHaveLength(500);
  expect(res.body.metadata.truncated).toBe(true);
});

test("a bad query is a 400", async () => {
  expect((await request(app).get("/api/v1/events?bbox=1,2,3")).status).toBe(400);
});

test("a malformed id is a 400", async () => {
  expect((await request(app).get("/api/v1/events/abc")).status).toBe(400);
});

test("an unknown id is a 404 with EVENT_NOT_FOUND", async () => {
  vi.spyOn(eventRepo, "findById").mockResolvedValue(null);
  const res = await request(app).get(`/api/v1/events/${new Types.ObjectId()}`);
  expect(res.status).toBe(404);
  expect(res.body.code).toBe("EVENT_NOT_FOUND");
});

test("a known id returns the event", async () => {
  const stored = doc();
  vi.spyOn(eventRepo, "findById").mockResolvedValue(stored);
  const res = await request(app).get(`/api/v1/events/${stored._id}`);
  expect(res.status).toBe(200);
  expect(res.body.metadata.event.id).toBe(String(stored._id));
});

test("last-sync lists every source, including one that never synced", async () => {
  vi.spyOn(statusRepo, "findAll").mockResolvedValue([
    {
      source: "usgs",
      lastAttemptAt: new Date("2026-11-20T00:00:00Z"),
      lastSuccessAt: new Date("2026-11-20T00:00:00Z"),
      lastErrorAt: null,
      lastError: null,
      consecutiveFailures: 0,
    },
  ]);
  const findById = vi.spyOn(eventRepo, "findById");
  const res = await request(app).get("/api/v1/events/meta/last-sync");

  expect(res.status).toBe(200);
  expect(findById).not.toHaveBeenCalled();
  expect(res.body.metadata.sources).toEqual([
    { source: "usgs", ok: true, lastSuccessAt: "2026-11-20T00:00:00.000Z", lastAttemptAt: "2026-11-20T00:00:00.000Z" },
    { source: "gdacs", ok: false, lastSuccessAt: null, lastAttemptAt: null },
  ]);
});

test("a source whose last attempt failed is not ok", async () => {
  vi.spyOn(statusRepo, "findAll").mockResolvedValue([
    {
      source: "gdacs",
      lastAttemptAt: new Date("2026-11-20T00:10:00Z"),
      lastSuccessAt: new Date("2026-11-20T00:00:00Z"),
      lastErrorAt: new Date("2026-11-20T00:10:00Z"),
      lastError: "HTTP 503",
      consecutiveFailures: 1,
    },
  ]);
  const res = await request(app).get("/api/v1/events/meta/last-sync");
  expect(res.body.metadata.sources[1]).toMatchObject({ source: "gdacs", ok: false });
});

test("every events route counts against the wide per-IP ceiling", async () => {
  vi.spyOn(eventRepo, "list").mockResolvedValue([]);
  vi.spyOn(eventRepo, "findById").mockResolvedValue(null);
  vi.spyOn(statusRepo, "findAll").mockResolvedValue([]);
  for (const path of ["/api/v1/events", "/api/v1/events/meta/last-sync", `/api/v1/events/${new Types.ObjectId()}`]) {
    const res = await request(app).get(path);
    expect(res.headers["ratelimit-limit"], path).toBe("3000");
  }
});
