export const STATS_RANGES = ["24h", "7d", "30d"] as const;
export type StatsRange = (typeof STATS_RANGES)[number];

export interface StatsWindow {
  range: StatsRange;
  bucket: "hour" | "day";
  from: Date;
  to: Date;
  previousFrom: Date;
  starts: Date[];
}

// Vietnam is UTC+7 all year, so whole days and hours there are plain arithmetic on UTC.
const VN_OFFSET_MS = 7 * 3_600_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const SHAPE: Record<StatsRange, { bucket: "hour" | "day"; count: number }> = {
  "24h": { bucket: "hour", count: 24 },
  "7d": { bucket: "day", count: 7 },
  "30d": { bucket: "day", count: 30 },
};

// Buckets are whole Vietnamese hours or days, the current one last, so the first bucket is never partial.
// The period compared with is as long as the range so far (the current bucket is partial), right before it.
export function statsWindow(range: StatsRange, now: Date): StatsWindow {
  const { bucket, count } = SHAPE[range];
  const size = bucket === "hour" ? HOUR_MS : DAY_MS;
  const local = now.getTime() + VN_OFFSET_MS;
  const current = local - (local % size) - VN_OFFSET_MS;
  const starts = Array.from({ length: count }, (_, i) => new Date(current - (count - 1 - i) * size));
  const from = starts[0];
  const previousFrom = new Date(2 * from.getTime() - now.getTime());
  return { range, bucket, from, to: now, previousFrom, starts };
}
