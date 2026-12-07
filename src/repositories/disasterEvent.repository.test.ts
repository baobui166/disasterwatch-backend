import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { connect, disconnect, skip } from "../testing/db.ts";
import DisasterEventModel, { type NormalizedEvent, type Zone } from "../model/disasterEvent.model.ts";
import repo from "./disasterEvent.repository.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = new Date("2026-11-20T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

const zone: Zone = {
  level: "red",
  label: "120 km/h",
  geometry: { type: "Polygon", coordinates: [[[110, 15], [111, 15], [111, 16], [110, 15]]] },
};

const event = (over: Partial<NormalizedEvent> = {}): NormalizedEvent => ({
  source: "gdacs",
  externalId: "TC-1",
  type: "cyclone",
  alertLevel: "red",
  title: "Typhoon",
  location: { type: "Point", coordinates: [110.5, 15.5] },
  startedAt: ago(2 * HOUR),
  sourceUpdatedAt: ago(HOUR),
  ...over,
});

describe.skipIf(Boolean(skip))("disasterEvent repository", () => {
  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await DisasterEventModel.deleteMany({});
  });

  test("upserting the same event twice keeps one document with the newer fields", async () => {
    await repo.upsertMany([event()], now);
    await repo.upsertMany([event({ title: "Typhoon KALMAEGI" })], now);
    expect(await DisasterEventModel.countDocuments()).toBe(1);
    expect((await DisasterEventModel.findOne().lean())?.title).toBe("Typhoon KALMAEGI");
  });

  test("an upsert without zones or sourceVersion keeps the stored ones", async () => {
    await repo.upsertMany([event({ zones: [zone], sourceVersion: "6" })], now);
    await repo.upsertMany([event({ title: "again" })], now);
    const doc = await DisasterEventModel.findOne().lean();
    expect(doc?.zones).toHaveLength(1);
    expect(doc?.sourceVersion).toBe("6");
  });

  test("a new event without zones is stored with an empty list", async () => {
    await repo.upsertMany([event()], now);
    expect((await DisasterEventModel.findOne().lean())?.zones).toEqual([]);
  });

  test("reports new events, then only the ones the source revised", async () => {
    const first = await repo.upsertMany([event(), event({ externalId: "FL-9", type: "flood" })], now);
    expect(first.created.map((d) => d.externalId).sort()).toEqual(["FL-9", "TC-1"]);
    expect(first.updated).toEqual([]);

    // Fetched again as they were: nothing to tell anyone.
    expect(await repo.upsertMany([event(), event({ externalId: "FL-9", type: "flood" })], now)).toEqual({
      created: [],
      updated: [],
    });

    // A newer update time, a new alert level, or new zones are revisions.
    const later = await repo.upsertMany(
      [event({ sourceUpdatedAt: now }), event({ externalId: "FL-9", type: "flood", alertLevel: "orange" })],
      now,
    );
    expect(later.created).toEqual([]);
    expect(later.updated.map((d) => d.externalId).sort()).toEqual(["FL-9", "TC-1"]);
    expect((await repo.upsertMany([event({ zones: [zone] })], now)).updated).toHaveLength(1);
  });

  test("findVersions returns only the ids already stored", async () => {
    await repo.upsertMany([event({ sourceVersion: "6" })], now);
    const versions = await repo.findVersions("gdacs", ["TC-1", "FL-9"]);
    expect([...versions.entries()]).toEqual([["TC-1", "6"]]);
  });

  test("list keeps events that happen during the window, not only those that start in it", async () => {
    await repo.upsertMany(
      [
        event({ externalId: "FL-long", type: "flood", startedAt: ago(20 * DAY), endedAt: new Date(now.getTime() + DAY) }),
        event({ source: "usgs", externalId: "eq-recent", type: "earthquake", startedAt: ago(2 * HOUR), endedAt: ago(2 * HOUR) }),
        event({ source: "usgs", externalId: "eq-old", type: "earthquake", startedAt: ago(3 * DAY), endedAt: ago(3 * DAY) }),
        event({ externalId: "WF-over", type: "wildfire", startedAt: ago(10 * DAY), endedAt: ago(9 * DAY) }),
        event({ externalId: "DR-open", type: "drought", startedAt: ago(5 * DAY), sourceUpdatedAt: ago(HOUR) }),
      ],
      now,
    );
    const docs = await repo.list({ from: ago(DAY), to: now }, 100);
    expect(docs.map((d) => d.externalId).sort()).toEqual(["DR-open", "FL-long", "eq-recent"]);
  });

  test("list filters by type, alert level and bbox, sorts newest first, and honours the limit", async () => {
    await repo.upsertMany(
      [
        event({ externalId: "FL-a", type: "flood", alertLevel: "red", startedAt: ago(3 * HOUR) }),
        event({ externalId: "FL-b", type: "flood", alertLevel: "red", startedAt: ago(HOUR) }),
        event({ externalId: "FL-green", type: "flood", alertLevel: "green" }),
        event({ externalId: "FL-far", type: "flood", alertLevel: "red", location: { type: "Point", coordinates: [120, 15] } }),
        event({ externalId: "TC-red", type: "cyclone", alertLevel: "red" }),
      ],
      now,
    );
    const filter = { types: ["flood" as const], alertLevels: ["red" as const], from: ago(DAY), to: now, bbox: [100, 5, 115, 25] as [number, number, number, number] };
    expect((await repo.list(filter, 100)).map((d) => d.externalId)).toEqual(["FL-b", "FL-a"]);
    expect((await repo.list(filter, 1)).map((d) => d.externalId)).toEqual(["FL-b"]);
  });

  test("bbox is a flat rectangle: a world box finds everything, region B stops at its top edge", async () => {
    await repo.upsertMany(
      [
        event({ externalId: "manila", location: { type: "Point", coordinates: [121, 14.6] } }),
        event({ externalId: "north", location: { type: "Point", coordinates: [120, 32] } }),
      ],
      now,
    );
    const ids = async (bbox: [number, number, number, number]) =>
      (await repo.list({ from: ago(DAY), to: now, bbox }, 100)).map((d) => d.externalId).sort();

    expect(await ids([-180, -90, 180, 90])).toEqual(["manila", "north"]);
    expect(await ids([-20, -10, 180, 40])).toEqual(["manila", "north"]);
    expect(await ids([90, -12, 150, 30])).toEqual(["manila"]);
  });

  test("findById returns the document or null", async () => {
    await repo.upsertMany([event()], now);
    const stored = await DisasterEventModel.findOne().lean();
    expect((await repo.findById(String(stored?._id)))?.externalId).toBe("TC-1");
    expect(await repo.findById("64b7f0c2a1b2c3d4e5f60718")).toBeNull();
  });
});
