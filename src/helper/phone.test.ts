import { expect, test } from "vitest";
import { normalizeVnPhone } from "./phone.ts";

test.each([
  ["0912345678", "0912345678"],
  ["0912 345 678", "0912345678"],
  ["0912.345.678", "0912345678"],
  ["0912-345-678", "0912345678"],
  ["+84912345678", "0912345678"],
  ["+84 912 345 678", "0912345678"],
])("%s is %s", (raw, phone) => {
  expect(normalizeVnPhone(raw)).toBe(phone);
});

test.each(["", "912345678", "09123456789", "84912345678", "+1 912 345 678", "0912abc678", "0912 345 67"])(
  "%j is not a Vietnamese number",
  (raw) => {
    expect(normalizeVnPhone(raw)).toBeNull();
  },
);
