import type { ZoneGeometry } from "../../model/disasterEvent.model.ts";

// Makes a source polygon light enough to send to phones on a weak signal:
// 1. coordinates rounded to 3 decimals (about 100 m, far finer than the zones
//    themselves) and points that become duplicates dropped;
// 2. a zone still over MAX_ZONE_BYTES is simplified (Douglas-Peucker) with a
//    growing tolerance until it fits.
// Every vertex kept is an original one, so a zone never grows past its source.

const MAX_ZONE_BYTES = 50_000;
// In degrees: about 200 m, 500 m, 1 km, 2 km, 5 km, 10 km.
const TOLERANCES = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1];

type Ring = number[][];

const round = (n: number) => Math.round(n * 1000) / 1000;

const roundRing = (ring: Ring): Ring => {
  const out: Ring = [];
  for (const point of ring) {
    const rounded = [round(point[0] ?? 0), round(point[1] ?? 0)];
    const last = out[out.length - 1];
    if (!last || last[0] !== rounded[0] || last[1] !== rounded[1]) out.push(rounded);
  }
  return out;
};

// Distance from p to the segment a-b (to a itself when a and b are the same point).
const distance = (p: number[], a: number[], b: number[]) => {
  const [px, py] = p as [number, number];
  const [ax, ay] = a as [number, number];
  const [bx, by] = b as [number, number];
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

// Douglas-Peucker, iterative (rings can have tens of thousands of points).
const simplifyRing = (ring: Ring, tolerance: number): Ring => {
  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;
  const stack: [number, number][] = [[0, ring.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop() as [number, number];
    let maxDistance = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = distance(ring[i] as number[], ring[first] as number[], ring[last] as number[]);
      if (d > maxDistance) {
        maxDistance = d;
        index = i;
      }
    }
    if (index !== -1 && maxDistance > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return ring.filter((_, i) => keep[i]);
};

// A closed ring needs 4 positions; one that would get fewer keeps `fallback`.
const atLeast4 = (ring: Ring, fallback: Ring) => (ring.length >= 4 ? ring : fallback);

const mapRings = (geometry: ZoneGeometry, fn: (ring: Ring) => Ring): ZoneGeometry =>
  geometry.type === "Polygon"
    ? { type: "Polygon", coordinates: geometry.coordinates.map(fn) }
    : { type: "MultiPolygon", coordinates: geometry.coordinates.map((polygon) => polygon.map(fn)) };

const size = (geometry: ZoneGeometry) => JSON.stringify(geometry).length;

export const compactGeometry = (geometry: ZoneGeometry): ZoneGeometry => {
  const rounded = mapRings(geometry, (ring) => atLeast4(roundRing(ring), ring));
  if (size(rounded) <= MAX_ZONE_BYTES) return rounded;

  let simplified = rounded;
  for (const tolerance of TOLERANCES) {
    simplified = mapRings(rounded, (ring) => atLeast4(simplifyRing(ring, tolerance), ring));
    if (size(simplified) <= MAX_ZONE_BYTES) break;
  }
  return simplified;
};
