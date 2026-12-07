import { readFileSync } from "node:fs";
import { beforeEach, expect, type MockInstance, test, vi } from "vitest";
import type { NormalizedEvent } from "../../model/disasterEvent.model.ts";
import eventRepo from "../../repositories/disasterEvent.repository.ts";
import { syncGdacs } from "./gdacs.sync.ts";
import { fetchJson, HttpStatusError } from "./http.ts";

vi.mock("./http.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./http.ts")>()),
  fetchJson: vi.fn(),
}));

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const list = load("gdacs-list.json");
const tcGeometry = load("gdacs-geometry-tc.json");
const flGeometry = load("gdacs-geometry-fl.json");
const [tc, fl, wfOutside] = list.features;
const tcId = `TC-${tc.properties.eventid}`;
const flId = `FL-${fl.properties.eventid}`;

// A full page (100 features) of out-of-region wildfires: nothing to keep, but
// it tells the sync that another page may follow.
const fullPage = { type: "FeatureCollection", features: Array.from({ length: 100 }, () => wfOutside) };

const now = new Date("2026-11-20T00:00:00Z");
const fetchMock = vi.mocked(fetchJson);
let upsert: MockInstance<typeof eventRepo.upsertMany>;

const isList = (url: string) => url.includes("geteventlist");
const page = (url: string) => Number(new URL(url).searchParams.get("pagenumber"));
const respond = (pages: Record<number, unknown>, geometry: (url: string) => unknown = (url) =>
  url.includes("eventtype=TC") ? tcGeometry : flGeometry) =>
  fetchMock.mockImplementation(async (url: string) => {
    if (isList(url)) {
      const body = pages[page(url)];
      if (body instanceof Error) throw body;
      return body;
    }
    return geometry(url);
  });
const stored = () => upsert.mock.calls.flatMap((call) => call[0] as NormalizedEvent[]);
const listCalls = () => fetchMock.mock.calls.filter(([url]) => isList(url));
const geometryCalls = () => fetchMock.mock.calls.filter(([url]) => !isList(url));

beforeEach(() => {
  vi.restoreAllMocks();
  fetchMock.mockReset();
  upsert = vi.spyOn(eventRepo, "upsertMany").mockResolvedValue({ created: [], updated: [] });
  vi.spyOn(eventRepo, "findVersions").mockResolvedValue(new Map());
});

test("pages until a page is not full", async () => {
  respond({ 1: fullPage, 2: list });
  expect(await syncGdacs(now)).toBe(3);
  expect(listCalls().map(([url]) => page(url))).toEqual([1, 2]);
});

test("a 404 past a full last page means the list has ended", async () => {
  respond({ 1: fullPage, 2: new HttpStatusError(404, "page 2") });
  await expect(syncGdacs(now)).resolves.toBe(0);
});

test("a server error on a later page fails the run, after storing the earlier pages", async () => {
  respond({ 1: { type: "FeatureCollection", features: [...fullPage.features.slice(0, 98), tc, fl] }, 2: new HttpStatusError(500, "page 2") });
  await expect(syncGdacs(now)).rejects.toMatchObject({ status: 500 });
  expect(stored().map((e) => e.externalId)).toEqual([tcId, flId]);
});

test("an empty body past a full last page also means the list has ended", async () => {
  respond({ 1: fullPage, 2: null });
  await expect(syncGdacs(now)).resolves.toBe(0);
});

test("a first page without features fails the run, so the source shows as down", async () => {
  respond({ 1: null });
  await expect(syncGdacs(now)).rejects.toThrow(/page 1/);
  respond({ 1: { error: "busy" } });
  await expect(syncGdacs(now)).rejects.toThrow(/page 1/);
});

test("an empty zone response keeps the stored zones and retries next time", async () => {
  respond({ 1: list }, () => null);
  await syncGdacs(now);
  const tcStored = stored().find((e) => e.externalId === tcId);
  expect(tcStored?.zones).toBeUndefined();
  expect(tcStored?.sourceVersion).toBeUndefined();
});

test("downloads zones for new cyclones and floods", async () => {
  respond({ 1: list });
  await syncGdacs(now);
  expect(geometryCalls()).toHaveLength(3); // TC, FL, and the FL copy
  const byId = new Map(stored().map((e) => [e.externalId, e]));
  expect(byId.get(tcId)?.zones).toHaveLength(3);
  expect(byId.get(flId)?.zones).toHaveLength(1);
});

test("does not download zones again for an episode already stored", async () => {
  respond({ 1: list });
  vi.spyOn(eventRepo, "findVersions").mockResolvedValue(
    new Map(list.features.map((f: { properties: Record<string, unknown> }) => [
      `${f.properties.eventtype}-${f.properties.eventid}`,
      String(f.properties.episodeid),
    ])),
  );
  await syncGdacs(now);
  expect(geometryCalls()).toHaveLength(0);
  expect(stored().every((e) => e.zones === undefined)).toBe(true);
});

test("a failed zone download still stores the event, without zones or version, so it is retried", async () => {
  respond({ 1: list }, (url) => {
    if (url.includes("eventtype=TC")) throw new Error("geometry down");
    return flGeometry;
  });
  await syncGdacs(now);
  const byId = new Map(stored().map((e) => [e.externalId, e]));
  expect(byId.get(tcId)?.zones).toBeUndefined();
  expect(byId.get(tcId)?.sourceVersion).toBeUndefined();
  expect(byId.get(flId)?.zones).toHaveLength(1);
});
