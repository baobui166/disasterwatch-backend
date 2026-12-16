import { afterEach, expect, test, vi } from "vitest";
import { readBoolean, readCount, readDuration, readNumber } from "./env.ts";
import { isInRegion } from "./sync.config.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("readNumber falls back when unset, parses decimals, rejects text", () => {
  vi.stubEnv("X_NUM", "");
  expect(readNumber("X_NUM", 4)).toBe(4);
  vi.stubEnv("X_NUM", "4.5");
  expect(readNumber("X_NUM", 4)).toBe(4.5);
  vi.stubEnv("X_NUM", "abc");
  expect(() => readNumber("X_NUM", 4)).toThrow(/X_NUM/);
});

test("readCount takes whole numbers from 0 up", () => {
  vi.stubEnv("X_COUNT", "");
  expect(readCount("X_COUNT", 1)).toBe(1);
  vi.stubEnv("X_COUNT", "2");
  expect(readCount("X_COUNT", 1)).toBe(2);
  vi.stubEnv("X_COUNT", "0");
  expect(readCount("X_COUNT", 1)).toBe(0);
  vi.stubEnv("X_COUNT", "1.5");
  expect(() => readCount("X_COUNT", 1)).toThrow(/X_COUNT/);
  vi.stubEnv("X_COUNT", "-1");
  expect(() => readCount("X_COUNT", 1)).toThrow(/X_COUNT/);
});

test("readBoolean accepts only true/false and falls back when unset", () => {
  vi.stubEnv("X_BOOL", "false");
  expect(readBoolean("X_BOOL", true)).toBe(false);
  vi.stubEnv("X_BOOL", "");
  expect(readBoolean("X_BOOL", true)).toBe(true);
  vi.stubEnv("X_BOOL", "yes");
  expect(() => readBoolean("X_BOOL", true)).toThrow(/X_BOOL/);
});

test("readDuration reads the ms format", () => {
  vi.stubEnv("X_DUR", "");
  expect(readDuration("X_DUR", "2m")).toBe(120_000);
});

test("isInRegion includes the edges of region B and nothing outside it", () => {
  expect(isInRegion(90, -12)).toBe(true);
  expect(isInRegion(150, 30)).toBe(true);
  expect(isInRegion(105.8, 21)).toBe(true);
  expect(isInRegion(89.9, 0)).toBe(false);
  expect(isInRegion(120, 30.1)).toBe(false);
});
