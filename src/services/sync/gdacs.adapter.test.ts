import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildGdacsListUrl, parseGdacsList, parseGdacsZones } from "./gdacs.adapter.ts";

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const list = load("gdacs-list.json");
const tcGeometry = load("gdacs-geometry-tc.json");
const flGeometry = load("gdacs-geometry-fl.json");

// Fixture features, in order: 1 TC in region, 2 FL in region, 3 WF outside,
// 4 EQ, 5 copy of 2 with an empty alert level, 6 copy of 1 without geometry.
const [tc, fl, , , flNoLevel] = list.features;

test("keeps only the in-region, non-earthquake, readable events", () => {
  const { items, rawCount } = parseGdacsList(list);
  expect(rawCount).toBe(6);
  expect(items.map((i) => i.event.externalId)).toEqual([
    `TC-${tc.properties.eventid}`,
    `FL-${fl.properties.eventid}`,
    `FL-${flNoLevel.properties.eventid}`,
  ]);
});

test("an empty or unexpected alert level becomes unknown", () => {
  const { items } = parseGdacsList(list);
  expect(items[2]?.event.alertLevel).toBe("unknown");
  expect(items[0]?.event.alertLevel).toBe("green");
});

test("maps an event: UTC dates, episode as version, report and geometry links", () => {
  const { items } = parseGdacsList(list);
  const flood = items[1];
  expect(flood?.event).toMatchObject({
    source: "gdacs",
    type: "flood",
    title: fl.properties.name,
    country: fl.properties.country,
    sourceVersion: String(fl.properties.episodeid),
    sourceUrl: fl.properties.url.report,
    location: { type: "Point", coordinates: fl.geometry.coordinates },
  });
  expect(flood?.event.startedAt.toISOString()).toBe(`${fl.properties.fromdate}.000Z`);
  expect(flood?.event.endedAt?.toISOString()).toBe(`${fl.properties.todate}.000Z`);
  expect(flood?.geometryUrl).toBe(fl.properties.url.geometry);
});

test("a zero severity with no unit is left out, a real one is kept", () => {
  const { items } = parseGdacsList(list);
  expect(items[1]?.event.severity).toBeUndefined();
  expect(items[0]?.event.severity).toMatchObject({ unit: "km/h" });
});

test("a missing or empty response is an empty page", () => {
  expect(parseGdacsList(null)).toEqual({ items: [], rawCount: 0 });
  expect(parseGdacsList({})).toEqual({ items: [], rawCount: 0 });
});

test("cyclone zones: the three overall wind areas, not the forecast steps", () => {
  const zones = parseGdacsZones(tcGeometry, "cyclone", "red");
  expect(zones.map((z) => [z.level, z.label])).toEqual([
    ["green", "60 km/h"],
    ["orange", "90 km/h"],
    ["red", "120 km/h"],
  ]);
  expect(zones[0]?.geometry.type).toBe("Polygon");
});

test("flood zones: the affected area at the event's level", () => {
  expect(parseGdacsZones(flGeometry, "flood", "orange").map((z) => [z.level, z.label])).toEqual([
    ["orange", "Affected area"],
  ]);
  expect(parseGdacsZones(flGeometry, "flood", "unknown")[0]?.level).toBe("green");
});

test("a geometry response without features is an error, not an empty zone list", () => {
  expect(() => parseGdacsZones(null, "cyclone", "red")).toThrow();
  expect(() => parseGdacsZones({ error: "busy" }, "flood", "green")).toThrow();
});

test("other event types get no zones", () => {
  expect(parseGdacsZones(tcGeometry, "wildfire", "green")).toEqual([]);
});

test("the list URL asks for our types, the date window and the page", () => {
  const url = buildGdacsListUrl({
    page: 2,
    from: new Date("2026-10-21T00:00:00Z"),
    to: new Date("2026-11-20T00:00:00Z"),
  });
  expect(url.startsWith("https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?")).toBe(true);
  expect(decodeURIComponent(url)).toContain("eventlist=TC;FL;VO;WF;DR");
  expect(decodeURIComponent(url)).toContain("alertlevel=Green;Orange;Red");
  expect(url).toContain("fromdate=2026-10-21");
  expect(url).toContain("todate=2026-11-20");
  expect(url).toContain("pagenumber=2");
});
