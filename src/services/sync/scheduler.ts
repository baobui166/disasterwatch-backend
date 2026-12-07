import { GDACS_SYNC_INTERVAL_MS, USGS_SYNC_INTERVAL_MS } from "../../config/sync.config.ts";
import myLogger from "../../logger/myLogger.log.ts";
import type { EventSource } from "../../model/disasterEvent.model.ts";
import statusRepo from "../../repositories/syncStatus.repository.ts";
import { syncGdacs } from "./gdacs.sync.ts";
import { syncUsgs } from "./usgs.sync.ts";

// Runs each source's sync on its own timer inside the API process. The
// sources are independent: one failing only marks its own status.

export interface SyncJob {
  source: EventSource;
  intervalMs: number;
  run: (now: Date) => Promise<number>;
}

// One run of a job, safe to call on every tick: skipped while the previous
// run of the same job is still going, and never throws.
export function createRunner(job: SyncJob): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    const now = new Date();
    try {
      const count = await job.run(now);
      await statusRepo.recordSuccess(job.source, now);
      myLogger.log(`${job.source}: ${count} events synced`, `sync:${job.source}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      myLogger.error(`${job.source} sync failed: ${message}`, `sync:${job.source}`);
      await statusRepo.recordFailure(job.source, now, message).catch((statusError: unknown) => {
        myLogger.error(`could not record the failure: ${String(statusError)}`, `sync:${job.source}`);
      });
    } finally {
      running = false;
    }
  };
}

export const defaultJobs = (): SyncJob[] => [
  { source: "usgs", intervalMs: USGS_SYNC_INTERVAL_MS, run: syncUsgs },
  { source: "gdacs", intervalMs: GDACS_SYNC_INTERVAL_MS, run: syncGdacs },
];

// Runs every job once now, then on its interval. Returns a function that stops them.
export function startSync(jobs: SyncJob[] = defaultJobs()): () => void {
  const timers = jobs.map((job) => {
    const runner = createRunner(job);
    void runner();
    return setInterval(() => void runner(), job.intervalMs);
  });
  return () => timers.forEach(clearInterval);
}

// Starts the sync once the database is reachable. If it never is, logs it and
// leaves the server running (it can still answer /health).
export async function startSyncWhenConnected(
  ready: Promise<unknown>,
  start: () => () => void = startSync,
): Promise<(() => void) | undefined> {
  try {
    await ready;
  } catch (error) {
    myLogger.error(`no database, disaster sync not started: ${String(error)}`, "sync");
    return undefined;
  }
  return start();
}
