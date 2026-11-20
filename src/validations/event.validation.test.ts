import { expect, test } from "vitest";
import { eventIdParams, listEventsQuery } from "./event.validation.ts";

const DAY = 24 * 60 * 60 * 1000;

test("no query means the last 7 days, no type or level filter", () => {
  const before = Date.now();
  const filter = listEventsQuery.parse({});
  expect(filter.to.getTime()).toBeGreaterThanOrEqual(before);
  expect(filter.to.getTime() - filter.from.getTime()).toBe(7 * DAY);
  expect(filter.types).toBeUndefined();
  expect(filter.alertLevels).toBeUndefined();
  expect(filter.bbox).toBeUndefined();
});

test("type and alertLevel take comma-separated lists", () => {
  const filter = listEventsQuery.parse({ type: "flood,cyclone", alertLevel: "red, orange" });
  expect(filter.types).toEqual(["flood", "cyclone"]);
  expect(filter.alertLevels).toEqual(["red", "orange"]);
});

test("empty items are dropped, and an empty list means no filter", () => {
  expect(listEventsQuery.parse({ type: "earthquake," }).types).toEqual(["earthquake"]);
  expect(listEventsQuery.parse({ type: "" }).types).toBeUndefined();
});

test("an unknown type or level is refused", () => {
  expect(() => listEventsQuery.parse({ type: "tsunami" })).toThrow();
  expect(() => listEventsQuery.parse({ alertLevel: "purple" })).toThrow();
});

test("from and to are read as dates; to defaults to now and from to 7 days before to", () => {
  const filter = listEventsQuery.parse({ to: "2026-11-20T00:00:00Z" });
  expect(filter.to.toISOString()).toBe("2026-11-20T00:00:00.000Z");
  expect(filter.from.toISOString()).toBe("2026-11-13T00:00:00.000Z");
});

test("a range over 31 days or upside down is refused", () => {
  expect(() => listEventsQuery.parse({ from: "2026-10-01T00:00:00Z", to: "2026-11-20T00:00:00Z" })).toThrow();
  expect(() => listEventsQuery.parse({ from: "2026-11-20T00:00:00Z", to: "2026-11-19T00:00:00Z" })).toThrow();
  expect(() => listEventsQuery.parse({ from: "yesterday" })).toThrow();
});

test("bbox must be four numbers in range, min before max", () => {
  expect(listEventsQuery.parse({ bbox: "100,5,110,25" }).bbox).toEqual([100, 5, 110, 25]);
  expect(() => listEventsQuery.parse({ bbox: "110,5,100,25" })).toThrow();
  expect(() => listEventsQuery.parse({ bbox: "100,-95,110,25" })).toThrow();
  expect(() => listEventsQuery.parse({ bbox: "100,5,110" })).toThrow();
  expect(() => listEventsQuery.parse({ bbox: "a,b,c,d" })).toThrow();
});

test("the id must be an ObjectId", () => {
  expect(() => eventIdParams.parse({ id: "abc" })).toThrow();
  expect(eventIdParams.parse({ id: "64b7f0c2a1b2c3d4e5f60718" })).toEqual({ id: "64b7f0c2a1b2c3d4e5f60718" });
});
