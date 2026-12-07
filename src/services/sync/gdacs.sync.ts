import { GDACS_MAX_PAGES, WINDOW_DAYS } from "../../config/sync.config.ts";
import myLogger from "../../logger/myLogger.log.ts";
import { publishEvents } from "../../realtime/socket.ts";
import eventRepo from "../../repositories/disasterEvent.repository.ts";
import { buildGdacsListUrl, GDACS_PAGE_SIZE, type GdacsItem, parseGdacsList, parseGdacsZones } from "./gdacs.adapter.ts";
import { fetchJson, HttpStatusError } from "./http.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const HAS_ZONES = new Set(["cyclone", "flood"]);

// Downloads the zones of the cyclones and floods whose episode we have not
// stored yet. A failed download keeps the event but leaves its zones and
// version unset, so the stored ones stay and the next run tries again.
async function attachZones(items: GdacsItem[]): Promise<void> {
  const candidates = items.filter((i) => HAS_ZONES.has(i.event.type) && i.geometryUrl);
  if (candidates.length === 0) return;

  const versions = await eventRepo.findVersions("gdacs", candidates.map((i) => i.event.externalId));
  for (const { event, geometryUrl } of candidates) {
    if (versions.get(event.externalId) === event.sourceVersion) continue;
    try {
      event.zones = parseGdacsZones(await fetchJson(geometryUrl as string), event.type, event.alertLevel);
    } catch (error) {
      myLogger.error(`zones of ${event.externalId} not loaded: ${(error as Error).message}`, "gdacs");
      event.sourceVersion = undefined;
    }
  }
}

// One GDACS sync over the whole window, page by page. Each page is stored as
// soon as it is read, so a failure on a later page keeps the earlier ones.
// Returns how many events were stored. Throws when the run failed.
export async function syncGdacs(now: Date = new Date()): Promise<number> {
  const from = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  let stored = 0;

  for (let page = 1; page <= GDACS_MAX_PAGES; page++) {
    let json: unknown;
    try {
      json = await fetchJson(buildGdacsListUrl({ page, from, to: now }));
    } catch (error) {
      // Past a last page that was exactly full, GDACS answers 404: the end.
      if (page > 1 && error instanceof HttpStatusError && error.status === 404) break;
      throw error;
    }

    // Page 1 always has a list, even an empty one. Without it GDACS is not
    // answering properly, and the run must fail so the map says so.
    if (page === 1 && !Array.isArray((json as { features?: unknown } | null)?.features)) {
      throw new Error("GDACS page 1 has no features");
    }

    const { items, rawCount } = parseGdacsList(json);
    await attachZones(items);
    const events = items.map((i) => i.event);
    publishEvents(await eventRepo.upsertMany(events, now));
    stored += events.length;

    if (rawCount < GDACS_PAGE_SIZE) break;
  }
  return stored;
}
