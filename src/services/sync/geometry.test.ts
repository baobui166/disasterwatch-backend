import { expect, test } from "vitest";
import { compactGeometry } from "./geometry.ts";

test("rounds to 3 decimals and drops points that become duplicates", () => {
  const result = compactGeometry({
    type: "Polygon",
    coordinates: [[[105.12345, 21.98765], [105.12349, 21.98761], [106, 22], [106, 21], [105.12345, 21.98765]]],
  });
  expect(result).toEqual({
    type: "Polygon",
    coordinates: [[[105.123, 21.988], [106, 22], [106, 21], [105.123, 21.988]]],
  });
});

test("keeps a ring as it was when rounding would leave fewer than 4 points", () => {
  const tiny = [[105.00011, 21.00011], [105.00012, 21.00012], [105.00013, 21.00011], [105.00011, 21.00011]];
  const result = compactGeometry({ type: "Polygon", coordinates: [tiny] });
  expect(result).toEqual({ type: "Polygon", coordinates: [tiny] });
});

// A flood-sized area: a wobbly ring of 30,000 points, about 2° across,
// far over 50 KB even after rounding (like the 214 KB Myanmar flood zone).
const bigRing = () => {
  const ring: number[][] = [];
  for (let i = 0; i < 30_000; i++) {
    const a = (i / 30_000) * 2 * Math.PI;
    const r = 1 + 0.05 * Math.sin(a * 40) + 0.01 * Math.sin(a * 997);
    ring.push([96 + r * Math.cos(a), 20 + r * Math.sin(a)]);
  }
  ring.push(ring[0] as number[]);
  return ring;
};

test("a zone over 50 KB is simplified under 50 KB, still closed and still in place", () => {
  const result = compactGeometry({ type: "Polygon", coordinates: [bigRing()] });
  expect(JSON.stringify(result).length).toBeLessThanOrEqual(50_000);

  const ring = (result as { coordinates: number[][][] }).coordinates[0] as number[][];
  expect(ring.length).toBeGreaterThanOrEqual(4);
  expect(ring[0]).toEqual(ring[ring.length - 1]);
  for (const [lng, lat] of ring) {
    expect(Math.hypot((lng as number) - 96, (lat as number) - 20)).toBeGreaterThan(0.9);
    expect(Math.hypot((lng as number) - 96, (lat as number) - 20)).toBeLessThan(1.1);
  }
});

test("a zone under 50 KB is not simplified", () => {
  const ring = [[105, 21], [105.5, 21.001], [106, 21], [106, 22], [105, 22], [105, 21]];
  expect(compactGeometry({ type: "Polygon", coordinates: [ring] })).toEqual({ type: "Polygon", coordinates: [ring] });
});

test("compacts every polygon of a MultiPolygon", () => {
  const result = compactGeometry({
    type: "MultiPolygon",
    coordinates: [[[[1.00001, 1], [2, 1], [2, 2], [1, 1]]], [[[3.33333, 3], [4, 3], [4, 4], [3.33333, 3]]]],
  });
  expect(result).toEqual({
    type: "MultiPolygon",
    coordinates: [[[[1, 1], [2, 1], [2, 2], [1, 1]]], [[[3.333, 3], [4, 3], [4, 4], [3.333, 3]]]],
  });
});
