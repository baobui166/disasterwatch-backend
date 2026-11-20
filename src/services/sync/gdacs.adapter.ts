import { GDACS_TYPES, isInRegion } from "../../config/sync.config.ts";
import myLogger from "../../logger/myLogger.log.ts";
import type {
  AlertLevel,
  EventType,
  NormalizedEvent,
  Zone,
  ZoneGeometry,
  ZoneLevel,
} from "../../model/disasterEvent.model.ts";
import { compactGeometry } from "./geometry.ts";

// GDACS events (cyclones, floods, volcanoes, wildfires, droughts) and the
// affected areas GDACS draws for them. GDACS cannot filter by region, so the
// whole list is paged through and filtered here.

const LIST_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH";
export const GDACS_PAGE_SIZE = 100;

const TYPES: Record<string, EventType> = {
  TC: "cyclone",
  FL: "flood",
  VO: "volcano",
  WF: "wildfire",
  DR: "drought",
};
const LEVELS: Record<string, ZoneLevel> = { green: "green", orange: "orange", red: "red" };

const ymd = (date: Date) => date.toISOString().slice(0, 10);

export const buildGdacsListUrl = ({ page, from, to }: { page: number; from: Date; to: Date }): string => {
  const params = new URLSearchParams({
    eventlist: GDACS_TYPES.join(";"),
    fromdate: ymd(from),
    todate: ymd(to),
    alertlevel: "Green;Orange;Red",
    pagenumber: String(page),
  });
  return `${LIST_URL}?${params}`;
};

export interface GdacsItem {
  event: NormalizedEvent;
  geometryUrl?: string;
}

interface GdacsFeature {
  geometry?: { coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// GDACS dates carry no time zone ("2026-10-24T01:00:00"); they are UTC.
const utcDate = (value: unknown): Date | undefined => {
  if (typeof value !== "string" || value === "") return undefined;
  const date = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const levelOf = (value: unknown): AlertLevel =>
  (typeof value === "string" && LEVELS[value.toLowerCase()]) || "unknown";

const severityOf = (value: unknown): NormalizedEvent["severity"] => {
  const s = (value ?? {}) as { severity?: unknown; severityunit?: unknown; severitytext?: unknown };
  if (!isNumber(s.severity)) return undefined;
  const unit = typeof s.severityunit === "string" ? s.severityunit : "";
  if (s.severity === 0 && unit === "") return undefined; // e.g. floods: "Magnitude 0"
  return {
    value: s.severity,
    unit,
    ...(typeof s.severitytext === "string" && s.severitytext ? { text: s.severitytext } : {}),
  };
};

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

// One feature, or null when we do not keep it (other type, outside region B).
// Throws when it is broken.
const toItem = (feature: GdacsFeature): GdacsItem | null => {
  const p = feature.properties ?? {};
  const type = typeof p.eventtype === "string" ? TYPES[p.eventtype] : undefined;
  if (!type) return null;

  const coords = feature.geometry?.coordinates;
  if (!Array.isArray(coords) || !isNumber(coords[0]) || !isNumber(coords[1])) {
    throw new Error("missing coordinates");
  }
  if (!isInRegion(coords[0], coords[1])) return null;

  const startedAt = utcDate(p.fromdate);
  const sourceUpdatedAt = utcDate(p.datemodified) ?? startedAt;
  if (p.eventid === undefined || !startedAt || !sourceUpdatedAt) {
    throw new Error("missing event id or dates");
  }

  const url = (p.url ?? {}) as { report?: unknown; geometry?: unknown };
  return {
    event: {
      source: "gdacs",
      externalId: `${p.eventtype}-${p.eventid}`,
      type,
      alertLevel: levelOf(p.alertlevel),
      title: text(p.name) ?? text(p.eventname) ?? `${type} ${p.eventid}`,
      description: text(p.description),
      country: text(p.country),
      severity: severityOf(p.severitydata),
      location: { type: "Point", coordinates: [coords[0], coords[1]] },
      startedAt,
      endedAt: utcDate(p.todate),
      sourceUpdatedAt,
      sourceVersion: p.episodeid === undefined ? undefined : String(p.episodeid),
      sourceUrl: text(url.report),
    },
    geometryUrl: text(url.geometry),
  };
};

// One page of the event list. `rawCount` is how many features the page had
// before filtering, so the caller knows whether another page may follow.
export const parseGdacsList = (json: unknown): { items: GdacsItem[]; rawCount: number } => {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return { items: [], rawCount: 0 };

  const items: GdacsItem[] = [];
  for (const feature of features as GdacsFeature[]) {
    try {
      const item = toItem(feature);
      if (item) items.push(item);
    } catch (error) {
      const p = feature?.properties ?? {};
      myLogger.error(`skipped GDACS ${String(p.eventtype)}-${String(p.eventid)}: ${(error as Error).message}`, "gdacs");
    }
  }
  return { items, rawCount: features.length };
};

const ZONE_ORDER: ZoneLevel[] = ["green", "orange", "red"];
const CYCLONE_CLASSES: Record<string, ZoneLevel> = {
  Poly_Green: "green",
  Poly_Orange: "orange",
  Poly_Red: "red",
};

const isArea = (geometry: unknown): geometry is ZoneGeometry => {
  const type = (geometry as { type?: unknown } | null)?.type;
  return type === "Polygon" || type === "MultiPolygon";
};

// The zones worth drawing, from a GDACS "getgeometry" response:
// - cyclone: the overall 60/90/120 km/h wind areas (labelled "… km/h"), not
//   the per-forecast-step areas (labelled with a date);
// - flood: the affected area, at the event's own level.
// Nothing for other types: we never draw an area the source did not give.
// Throws on a response with no `features`: an empty answer must not replace
// the zones already stored (the caller then retries on the next run).
export const parseGdacsZones = (json: unknown, type: EventType, alertLevel: AlertLevel): Zone[] => {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) throw new Error("GDACS geometry response has no features");

  const zones: Zone[] = [];
  for (const feature of features as { geometry?: unknown; properties?: Record<string, unknown> }[]) {
    const p = feature.properties ?? {};
    const label = typeof p.polygonlabel === "string" ? p.polygonlabel : "";
    if (!isArea(feature.geometry)) continue;

    if (type === "cyclone") {
      const level = typeof p.Class === "string" ? CYCLONE_CLASSES[p.Class] : undefined;
      if (level && /km\/h$/.test(label)) {
        zones.push({ level, label, geometry: compactGeometry(feature.geometry) });
      }
    } else if (type === "flood" && p.Class === "Poly_Affected") {
      const level = alertLevel === "unknown" ? "green" : alertLevel;
      zones.push({ level, label, geometry: compactGeometry(feature.geometry) });
    }
  }
  return zones.sort((a, b) => ZONE_ORDER.indexOf(a.level) - ZONE_ORDER.indexOf(b.level));
};
