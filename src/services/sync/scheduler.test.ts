import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import statusRepo from "../../repositories/syncStatus.repository.ts";
import { createRunner, type SyncJob, startSync, startSyncWhenConnected } from "./scheduler.ts";

let success: MockInstance<typeof statusRepo.recordSuccess>;
let failure: MockInstance<typeof statusRepo.recordFailure>;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useFakeTimers();
  success = vi.spyOn(statusRepo, "recordSuccess").mockResolvedValue(undefined);
  failure = vi.spyOn(statusRepo, "recordFailure").mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
});

const job = (run: SyncJob["run"], intervalMs = 1000, source: SyncJob["source"] = "usgs"): SyncJob => ({
  source,
  intervalMs,
  run,
});

test("a run still going is not started a second time", async () => {
  let finish!: (n: number) => void;
  const run = vi.fn(() => new Promise<number>((resolve) => (finish = resolve)));
  const runner = createRunner(job(run));

  const first = runner();
  await runner();
  expect(run).toHaveBeenCalledTimes(1);

  finish(1);
  await first;
  const second = runner();
  expect(run).toHaveBeenCalledTimes(2);
  finish(2);
  await second;
});

test("a success is recorded", async () => {
  await createRunner(job(async () => 5, 1000, "gdacs"))();
  expect(success).toHaveBeenCalledWith("gdacs", expect.any(Date));
  expect(failure).not.toHaveBeenCalled();
});

test("a failure is recorded and never thrown", async () => {
  await expect(
    createRunner(job(async () => {
      throw new Error("boom");
    }, 1000, "gdacs"))(),
  ).resolves.toBeUndefined();
  expect(failure).toHaveBeenCalledWith("gdacs", expect.any(Date), "boom");
});

test("a failure to record the status is not thrown either", async () => {
  failure.mockRejectedValue(new Error("db down"));
  await expect(
    createRunner(job(async () => {
      throw new Error("boom");
    }))(),
  ).resolves.toBeUndefined();
});

test("each job runs at once and then on its own interval; one failing does not stop the other; stop stops both", async () => {
  const a = vi.fn(async () => {
    throw new Error("always");
  });
  const b = vi.fn(async () => 1);
  const stop = startSync([job(a, 1000, "usgs"), job(b, 5000, "gdacs")]);

  await vi.advanceTimersByTimeAsync(0);
  expect(a).toHaveBeenCalledTimes(1);
  expect(b).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(5000);
  expect(a).toHaveBeenCalledTimes(6);
  expect(b).toHaveBeenCalledTimes(2);

  stop();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(a).toHaveBeenCalledTimes(6);
  expect(b).toHaveBeenCalledTimes(2);
});

test("no database at start: no crash and no sync", async () => {
  const start = vi.fn(() => () => {});
  await expect(startSyncWhenConnected(Promise.reject(new Error("no db")), start)).resolves.toBeUndefined();
  expect(start).not.toHaveBeenCalled();
});

test("once connected, sync starts once and the stop function is handed back", async () => {
  const stop = () => {};
  const start = vi.fn(() => stop);
  await expect(startSyncWhenConnected(Promise.resolve(), start)).resolves.toBe(stop);
  expect(start).toHaveBeenCalledTimes(1);
});
