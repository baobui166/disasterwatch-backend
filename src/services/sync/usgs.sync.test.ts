import { readFileSync } from "node:fs";
import { beforeEach, expect, type MockInstance, test, vi } from "vitest";
import eventRepo from "../../repositories/disasterEvent.repository.ts";
import statusRepo from "../../repositories/syncStatus.repository.ts";
import { publishEvents } from "../../realtime/socket.ts";
import { fetchJson } from "./http.ts";
import { syncUsgs } from "./usgs.sync.ts";

vi.mock("../../realtime/socket.ts", () => ({ publishEvents: vi.fn() }));

vi.mock("./http.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./http.ts")>()),
  fetchJson: vi.fn(),
}));

const fixture = JSON.parse(readFileSync(new URL("./fixtures/usgs.json", import.meta.url), "utf8"));
const now = new Date("2026-11-20T00:15:00Z");
const fetchMock = vi.mocked(fetchJson);
let upsert: MockInstance<typeof eventRepo.upsertMany>;

beforeEach(() => {
  vi.restoreAllMocks();
  fetchMock.mockReset().mockResolvedValue(fixture);
  upsert = vi.spyOn(eventRepo, "upsertMany").mockResolvedValue({ created: [], updated: [] });
});

test("first sync asks for the whole window and stores what it gets", async () => {
  vi.spyOn(statusRepo, "findBySource").mockResolvedValue(null);
  expect(await syncUsgs(now)).toBe(3);
  expect(fetchMock.mock.calls[0]?.[0]).not.toContain("updatedafter");
  expect(upsert).toHaveBeenCalledWith(expect.any(Array), now);
  expect((upsert.mock.calls[0]?.[0] as unknown[]).length).toBe(3);
});

test("later syncs ask only for what changed since 10 minutes before the last success", async () => {
  vi.spyOn(statusRepo, "findBySource").mockResolvedValue({
    source: "usgs",
    lastAttemptAt: new Date("2026-11-20T00:10:00Z"),
    lastSuccessAt: new Date("2026-11-20T00:10:00Z"),
    lastErrorAt: null,
    lastError: null,
    consecutiveFailures: 0,
  });
  await syncUsgs(now);
  expect(fetchMock.mock.calls[0]?.[0]).toContain("updatedafter=2026-11-20T00%3A00%3A00.000Z");
});

test("what the store reports as changed goes out to the people watching", async () => {
  vi.spyOn(statusRepo, "findBySource").mockResolvedValue(null);
  const changes = { created: [{ externalId: "us1" }], updated: [] } as never;
  upsert.mockResolvedValue(changes);
  await syncUsgs(now);
  expect(publishEvents).toHaveBeenCalledWith(changes);
});
