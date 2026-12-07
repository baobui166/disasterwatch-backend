import assert from "node:assert/strict";
import crypto from "node:crypto";
import { afterEach, test, vi } from "vitest";
import keyTokenService from "./keyToken.service.ts";
import userRepo from "../repositories/user.repository.ts";
import { createTokenPair } from "../authentication/authUtils.ts";
import authService from "./auth.service.ts";

const USER = "a".repeat(24);
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

afterEach(() => {
  vi.restoreAllMocks();
});

// A stored session whose current refresh token is `current`.
const setup = ({
  current,
  used = [],
  user = { _id: USER, isBanned: false, role: "citizen" },
}: {
  current: string;
  used?: string[];
  user?: object;
}) => {
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({
    _id: "k1",
    publicKey,
    privateKey,
    refreshToken: current,
    refreshTokensUsed: used,
  } as never);
  vi.spyOn(userRepo, "findById").mockResolvedValue(user as never);
  return {
    remove: vi.spyOn(keyTokenService, "removeKeyById").mockResolvedValue({} as never),
    update: vi.spyOn(keyTokenService, "updateRefreshToken").mockResolvedValue(null),
  };
};

const issue = () => createTokenPair({ userId: USER, remember: true }, publicKey, privateKey);

test("a refresh token that was already exchanged ends the whole session", async () => {
  const old = issue().refreshToken;
  const { remove, update } = setup({ current: issue().refreshToken, used: [old] });

  await assert.rejects(authService.refreshToken({ userId: USER, refreshToken: old }), { status: 403 });
  assert.equal(remove.mock.calls.length, 1);
  assert.equal(update.mock.calls.length, 0);
});

test("a token that is not the current one is refused but keeps the session", async () => {
  const { remove } = setup({ current: issue().refreshToken });

  await assert.rejects(
    authService.refreshToken({ userId: USER, refreshToken: issue().refreshToken }),
    { status: 401 },
  );
  assert.equal(remove.mock.calls.length, 0);
});

test("the current token is exchanged for a new pair, and the old one is remembered", async () => {
  const current = issue().refreshToken;
  const { update } = setup({ current });

  const result = await authService.refreshToken({ userId: USER, refreshToken: current });

  assert.equal(update.mock.calls.length, 1);
  const call = update.mock.calls[0]![0];
  assert.equal(call.oldRefreshToken, current);
  assert.equal(call.newRefreshToken, result.tokens.refreshToken);
  assert.notEqual(result.tokens.refreshToken, current);
});

test("a blocked account cannot refresh", async () => {
  const current = issue().refreshToken;
  const { update } = setup({
    current,
    user: { _id: USER, isBanned: true, role: "citizen" },
  });

  await assert.rejects(authService.refreshToken({ userId: USER, refreshToken: current }), { status: 403 });
  assert.equal(update.mock.calls.length, 0);
});
