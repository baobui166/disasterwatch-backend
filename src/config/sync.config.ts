import { readBoolean, readDuration, readNumber } from "./env.ts";

// What the disaster data sync fetches and how often
// (docs/superpowers/specs/2026-11-20-disaster-events-backend-design.md).

// Region B: South-East Asia and the western Pacific, wide enough to see a
// typhoon while it is still east of the Philippines. Change the numbers to
// change the region.
export const REGION = { minLng: 90, minLat: -12, maxLng: 150, maxLat: 30 } as const;

// How far back a sync looks: also the longest filter the map offers.
export const WINDOW_DAYS = 30;

// GDACS event types we take. No "EQ": GDACS gets its earthquakes from USGS,
// which we read directly, so taking both would store each quake twice.
export const GDACS_TYPES = ["TC", "FL", "VO", "WF", "DR"] as const;

// A safety stop for GDACS paging (about 8 pages cover 30 days worldwide).
export const GDACS_MAX_PAGES = 30;

export const USGS_MIN_MAGNITUDE = readNumber("USGS_MIN_MAGNITUDE", 4);
export const USGS_SYNC_INTERVAL_MS = readDuration("USGS_SYNC_INTERVAL", "2m");
export const GDACS_SYNC_INTERVAL_MS = readDuration("GDACS_SYNC_INTERVAL", "10m");
export const SYNC_ENABLED = readBoolean("SYNC_ENABLED", true);

export const isInRegion = (lng: number, lat: number): boolean =>
  lng >= REGION.minLng && lng <= REGION.maxLng && lat >= REGION.minLat && lat <= REGION.maxLat;
