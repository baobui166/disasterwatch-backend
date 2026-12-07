import { publishEvents } from "../../realtime/socket.ts";
import eventRepo from "../../repositories/disasterEvent.repository.ts";
import statusRepo from "../../repositories/syncStatus.repository.ts";
import { fetchJson } from "./http.ts";
import { buildUsgsUrl, parseUsgs } from "./usgs.adapter.ts";

// Overlap with the previous run, so an event updated while it ran is not missed.
const OVERLAP_MS = 10 * 60 * 1000;

// One USGS sync: the first run takes the whole window; later runs ask only for
// what changed since the last success (USGS revises magnitudes after the fact).
// Returns how many events were stored. Throws when the run failed.
export async function syncUsgs(now: Date = new Date()): Promise<number> {
  const status = await statusRepo.findBySource("usgs");
  const updatedAfter = status?.lastSuccessAt
    ? new Date(status.lastSuccessAt.getTime() - OVERLAP_MS)
    : undefined;

  const events = parseUsgs(await fetchJson(buildUsgsUrl({ now, updatedAfter })));
  publishEvents(await eventRepo.upsertMany(events, now));
  return events.length;
}
