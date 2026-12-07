import { REGION, USGS_MIN_MAGNITUDE, WINDOW_DAYS } from "../../config/sync.config.ts";
import myLogger from "../../logger/myLogger.log.ts";
import type { AlertLevel, NormalizedEvent } from "../../model/disasterEvent.model.ts";

// USGS earthquakes (FDSN event service, GeoJSON). USGS filters by region,
// magnitude and time itself, so only what we keep comes over the wire.

const BASE_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query";
const DAY_MS = 24 * 60 * 60 * 1000;

// PAGER has four levels, GDACS three: "yellow" (regional response) counts as orange.
const PAGER_LEVELS: Record<string, AlertLevel> = {
  green: "green",
  yellow: "orange",
  orange: "orange",
  red: "red",
};

export const buildUsgsUrl = ({ now, updatedAfter }: { now: Date; updatedAfter?: Date }): string => {
  const params = new URLSearchParams({
    format: "geojson",
    eventtype: "earthquake",
    orderby: "time",
    minlatitude: String(REGION.minLat),
    maxlatitude: String(REGION.maxLat),
    minlongitude: String(REGION.minLng),
    maxlongitude: String(REGION.maxLng),
    minmagnitude: String(USGS_MIN_MAGNITUDE),
    starttime: new Date(now.getTime() - WINDOW_DAYS * DAY_MS).toISOString(),
  });
  if (updatedAfter) params.set("updatedafter", updatedAfter.toISOString());
  return `${BASE_URL}?${params}`;
};

interface UsgsFeature {
  id?: unknown;
  geometry?: { coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// One feature, or null when it is not an earthquake. Throws when it is broken.
const toEvent = (feature: UsgsFeature): NormalizedEvent | null => {
  const p = feature.properties ?? {};
  if (p.type !== "earthquake") return null;

  const coords = feature.geometry?.coordinates;
  if (!Array.isArray(coords) || !isNumber(coords[0]) || !isNumber(coords[1])) {
    throw new Error("missing coordinates");
  }
  if (typeof feature.id !== "string" || !isNumber(p.mag) || !isNumber(p.time)) {
    throw new Error("missing id, magnitude or time");
  }

  const depth = isNumber(coords[2]) ? `, sâu ${Math.round(coords[2])} km` : "";
  const time = new Date(p.time);
  return {
    source: "usgs",
    externalId: feature.id,
    type: "earthquake",
    alertLevel: (typeof p.alert === "string" && PAGER_LEVELS[p.alert]) || "unknown",
    title: String(p.place || p.title || `M ${p.mag}`),
    severity: { value: p.mag, unit: "M", text: `M ${p.mag}${depth}` },
    location: { type: "Point", coordinates: [coords[0], coords[1]] },
    startedAt: time,
    endedAt: time,
    sourceUpdatedAt: new Date(isNumber(p.updated) ? p.updated : p.time),
    sourceUrl: typeof p.url === "string" ? p.url : undefined,
  };
};

// Throws only when the whole response is unusable; a broken feature is
// logged and skipped so the rest still gets stored.
export const parseUsgs = (json: unknown): NormalizedEvent[] => {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) throw new Error("USGS response has no features");

  const events: NormalizedEvent[] = [];
  for (const feature of features as UsgsFeature[]) {
    try {
      const event = toEvent(feature);
      if (event) events.push(event);
    } catch (error) {
      myLogger.error(`skipped USGS feature ${String(feature?.id)}: ${(error as Error).message}`, "usgs");
    }
  }
  return events;
};
