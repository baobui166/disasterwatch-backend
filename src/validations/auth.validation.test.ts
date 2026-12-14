import assert from "node:assert/strict";
import { test } from "vitest";
import { login, register } from "./auth.validation.ts";

const EMAIL = "an.nguyen@gmail.com";
const parse = (password: string, email = EMAIL) =>
  register.body.safeParse({ name: "An", email, password, phone: "0912345678" });
const failsOnPassword = (result: ReturnType<typeof parse>) =>
  !result.success && result.error.issues.some((i) => i.path[0] === "password");

test("a phone number is required, Vietnamese, and stored in one form", () => {
  const withPhone = (phone?: string) =>
    register.body.safeParse({ name: "An", email: EMAIL, password: "Demo@123", phone });
  const failsOnPhone = (result: ReturnType<typeof withPhone>) =>
    !result.success && result.error.issues.some((i) => i.path[0] === "phone");
  assert.ok(failsOnPhone(withPhone()));
  assert.ok(failsOnPhone(withPhone("")));
  assert.ok(failsOnPhone(withPhone("12345")));
  const parsed = withPhone("+84 912 345 678");
  assert.ok(parsed.success);
  assert.equal(parsed.data.phone, "0912345678");
});

test("accepts a password with all four kinds of character", () => {
  assert.ok(parse("Demo@123").success);
});

test("counts Vietnamese letters with accents as letters", () => {
  assert.ok(parse("Mật@khẩu1").success);
});

test("rejects fewer than 8 and more than 100 characters", () => {
  assert.ok(failsOnPassword(parse("Aa@1234")));
  assert.ok(failsOnPassword(parse(`Aa@1${"x".repeat(97)}`)));
  assert.ok(parse(`Aa@1${"x".repeat(96)}`).success);
});

test("rejects a password missing one kind of character", () => {
  assert.ok(failsOnPassword(parse("demo@1234"))); // no capital
  assert.ok(failsOnPassword(parse("DEMO@1234"))); // no lower case
  assert.ok(failsOnPassword(parse("Demo@abcd"))); // no number
  assert.ok(failsOnPassword(parse("Demo12345"))); // no symbol
  assert.ok(failsOnPassword(parse("Demo 1234"))); // a space is not a symbol
});

test("rejects a password that contains the part of the email before the @", () => {
  const result = parse("An.nguyen1!");
  assert.ok(failsOnPassword(result));
  assert.match(result.error!.issues[0]!.message, /email/i);
  assert.ok(failsOnPassword(parse("xxAN.NGUYENxx1!")));
});

test("rejects a password that contains the whole email", () => {
  assert.ok(failsOnPassword(parse("Xan.nguyen@gmail.com1")));
});

test("ignores a part before the @ shorter than 3 characters", () => {
  assert.ok(parse("Ab@12345", "ab@x.com").success);
});

test("a missing email fails on the email without throwing", () => {
  const result = register.body.safeParse({ name: "An", password: "Demo@123" });
  assert.equal(result.success, false);
});

test("login still accepts any non-empty password, so old accounts can sign in", () => {
  assert.ok(login.body.safeParse({ email: EMAIL, password: "abc123" }).success);
  assert.ok(!login.body.safeParse({ email: EMAIL, password: "" }).success);
});
