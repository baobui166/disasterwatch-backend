import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fetchJson, HttpStatusError } from "./http.ts";

const fetchMock = vi.fn();
const reply = (status: number, body: string) => new Response(body, { status });
const URL = "https://source.test/data";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test("returns the parsed JSON body", async () => {
  fetchMock.mockResolvedValueOnce(reply(200, '{"a":1}'));
  expect(await fetchJson(URL, { retryDelayMs: 0 })).toEqual({ a: 1 });
});

test("retries server errors and succeeds on the third attempt", async () => {
  fetchMock
    .mockResolvedValueOnce(reply(503, ""))
    .mockResolvedValueOnce(reply(503, ""))
    .mockResolvedValueOnce(reply(200, "[]"));
  expect(await fetchJson(URL, { retryDelayMs: 0 })).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("gives up after two retries with the HTTP status", async () => {
  fetchMock.mockImplementation(async () => reply(503, ""));
  const error = await fetchJson(URL, { retryDelayMs: 0 }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpStatusError);
  expect((error as HttpStatusError).status).toBe(503);
  expect((error as Error).message).toBe(`HTTP 503 ${URL}`);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("does not retry a client error", async () => {
  fetchMock.mockResolvedValue(reply(404, ""));
  await expect(fetchJson(URL, { retryDelayMs: 0 })).rejects.toMatchObject({ status: 404 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("retries a network failure", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(reply(200, "{}"));
  expect(await fetchJson(URL, { retryDelayMs: 0 })).toEqual({});
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("an empty 200 body reads as null", async () => {
  fetchMock.mockResolvedValueOnce(reply(200, ""));
  expect(await fetchJson(URL, { retryDelayMs: 0 })).toBeNull();
});

test("passes a timeout signal to fetch", async () => {
  fetchMock.mockResolvedValueOnce(reply(200, "{}"));
  await fetchJson(URL, { retryDelayMs: 0 });
  expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
});
