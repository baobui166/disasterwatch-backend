import { expect, test } from "vitest";
import { statsWindow } from "./statsWindow.ts";

const NOW = new Date("2026-12-09T03:17:00Z"); // 10:17 on 9/12 in Vietnam

test("7 days are 7 Vietnamese days, today included", () => {
  const w = statsWindow("7d", NOW);
  expect(w.bucket).toBe("day");
  expect(w.starts.map((d) => d.toISOString())).toEqual([
    "2026-12-02T17:00:00.000Z", "2026-12-03T17:00:00.000Z", "2026-12-04T17:00:00.000Z", "2026-12-05T17:00:00.000Z",
    "2026-12-06T17:00:00.000Z", "2026-12-07T17:00:00.000Z", "2026-12-08T17:00:00.000Z",
  ]);
  expect(w.from).toEqual(w.starts[0]);
  expect(w.to).toEqual(NOW);
});

// The range so far is 6 days 10 h 17 min: the period it is compared with is as long, right before it.
test("the previous period is as long as this one, right before it", () => {
  const w = statsWindow("7d", NOW);
  expect(w.previousFrom.toISOString()).toBe("2026-11-26T06:43:00.000Z");
  expect(w.from.getTime() - w.previousFrom.getTime()).toBe(w.to.getTime() - w.from.getTime());
});

test("just after midnight in Vietnam, today is already the new day", () => {
  const w = statsWindow("7d", new Date("2026-12-08T17:30:00Z")); // 00:30 on 9/12 in Vietnam
  expect(w.starts.at(-1)!.toISOString()).toBe("2026-12-08T17:00:00.000Z");
});

test("24 hours are 24 hours, the current one last", () => {
  const w = statsWindow("24h", NOW);
  expect(w.bucket).toBe("hour");
  expect(w.starts).toHaveLength(24);
  expect(w.starts[0].toISOString()).toBe("2026-12-08T04:00:00.000Z");
  expect(w.starts.at(-1)!.toISOString()).toBe("2026-12-09T03:00:00.000Z");
  expect(w.previousFrom.toISOString()).toBe("2026-12-07T04:43:00.000Z");
});

test("30 days start 29 days before today", () => {
  const w = statsWindow("30d", NOW);
  expect(w.starts).toHaveLength(30);
  expect(w.from.toISOString()).toBe("2026-11-09T17:00:00.000Z");
});
