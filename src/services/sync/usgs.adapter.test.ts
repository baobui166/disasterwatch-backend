import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildUsgsUrl, parseUsgs } from "./usgs.adapter.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/usgs.json", import.meta.url), "utf8"));

const feature = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => ({
  type: "Feature",
  id: "us-test",
  geometry: { type: "Point", coordinates: [105.5, 21.2, 12.4] },
  properties: {
    mag: 4.6,
    place: "20 km N of Hoa Binh, Vietnam",
    time: Date.UTC(2026, 10, 19, 3, 0),
    updated: Date.UTC(2026, 10, 19, 4, 0),
    url: "https://earthquake.usgs.gov/earthquakes/eventpage/us-test",
    alert: null,
    type: "earthquake",
    title: "M 4.6 - 20 km N of Hoa Binh, Vietnam",
    ...props,
  },
  ...over,
});
const collection = (...features: unknown[]) => ({ type: "FeatureCollection", features });

test("maps the real fixture: PAGER green stays green, no PAGER level is unknown", () => {
  const events = parseUsgs(fixture);
  expect(events).toHaveLength(3);
  expect(events.filter((e) => e.alertLevel === "green")).toHaveLength(1);
  expect(events.filter((e) => e.alertLevel === "unknown")).toHaveLength(2);
  expect(events.every((e) => e.source === "usgs" && e.type === "earthquake")).toBe(true);
});

test("maps one earthquake field by field", () => {
  const [event] = parseUsgs(collection(feature()));
  expect(event).toEqual({
    source: "usgs",
    externalId: "us-test",
    type: "earthquake",
    alertLevel: "unknown",
    title: "20 km N of Hoa Binh, Vietnam",
    severity: { value: 4.6, unit: "M", text: "M 4.6, sâu 12 km" },
    location: { type: "Point", coordinates: [105.5, 21.2] },
    startedAt: new Date(Date.UTC(2026, 10, 19, 3, 0)),
    endedAt: new Date(Date.UTC(2026, 10, 19, 3, 0)),
    sourceUpdatedAt: new Date(Date.UTC(2026, 10, 19, 4, 0)),
    sourceUrl: "https://earthquake.usgs.gov/earthquakes/eventpage/us-test",
  });
});

test("PAGER yellow becomes orange, red stays red", () => {
  const events = parseUsgs(
    collection(feature({ id: "a" }, { alert: "yellow" }), feature({ id: "b" }, { alert: "red" })),
  );
  expect(events.map((e) => e.alertLevel)).toEqual(["orange", "red"]);
});

test("skips anything that is not an earthquake", () => {
  expect(parseUsgs(collection(feature({}, { type: "quarry blast" })))).toEqual([]);
});

test("skips a broken feature and keeps the others", () => {
  const events = parseUsgs(collection(feature({ id: "bad", geometry: null }), feature({ id: "good" })));
  expect(events.map((e) => e.externalId)).toEqual(["good"]);
});

test("a response without features is an error", () => {
  expect(() => parseUsgs({})).toThrow();
});

test("the URL asks USGS for region B, 30 days, magnitude 4 and up", () => {
  const url = buildUsgsUrl({ now: new Date("2026-11-20T00:00:00Z") });
  expect(url.startsWith("https://earthquake.usgs.gov/fdsnws/event/1/query?")).toBe(true);
  expect(url).toContain("format=geojson");
  expect(url).toContain("eventtype=earthquake");
  expect(url).toContain("starttime=2026-10-21T00%3A00%3A00.000Z");
  expect(url).toContain("minlongitude=90");
  expect(url).toContain("maxlongitude=150");
  expect(url).toContain("minlatitude=-12");
  expect(url).toContain("maxlatitude=30");
  expect(url).toContain("minmagnitude=4");
  expect(url).not.toContain("updatedafter");
});

test("the URL carries updatedafter when given", () => {
  const url = buildUsgsUrl({
    now: new Date("2026-11-20T00:00:00Z"),
    updatedAfter: new Date("2026-11-19T23:50:00Z"),
  });
  expect(url).toContain("updatedafter=2026-11-19T23%3A50%3A00.000Z");
});
