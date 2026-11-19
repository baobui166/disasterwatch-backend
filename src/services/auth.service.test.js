"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
// The auth module insists on this at load time; the value does not matter here.
process.env.PASSWORD_PEPPER ??= "test-pepper";
const keyTokenService = require("./keyToken.service");
const userRepo = require("../repositories/user.repository");
const { createTokenPair } = require("../authentication/authUtils");
const { refreshToken } = require("./auth.service");

const USER = "a".repeat(24);
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

// A stored session whose current refresh token is `current`.
const setup = (t, { current, used = [], user = { _id: USER, user_status: "active" } }) => {
  t.mock.method(keyTokenService, "findByUserID", async () => ({
    _id: "k1",
    publicKey,
    privateKey,
    refreshToken: current,
    refreshTokensUsed: used,
  }));
  t.mock.method(userRepo, "findById", async () => user);
  return {
    remove: t.mock.method(keyTokenService, "removeKeyById", async () => {}),
    update: t.mock.method(keyTokenService, "updateRefreshToken", async () => {}),
  };
};

const issue = () => createTokenPair({ userId: USER, remember: true }, publicKey, privateKey);

test("a refresh token that was already exchanged ends the whole session", async (t) => {
  const old = issue().refreshToken;
  const { remove, update } = setup(t, { current: issue().refreshToken, used: [old] });

  await assert.rejects(refreshToken({ userId: USER, refreshToken: old }), { status: 403 });
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(update.mock.callCount(), 0);
});

test("a token that is not the current one is refused but keeps the session", async (t) => {
  const { remove } = setup(t, { current: issue().refreshToken });

  await assert.rejects(
    refreshToken({ userId: USER, refreshToken: issue().refreshToken }),
    { status: 401 },
  );
  assert.equal(remove.mock.callCount(), 0);
});

test("the current token is exchanged for a new pair, and the old one is remembered", async (t) => {
  const current = issue().refreshToken;
  const { update } = setup(t, { current });

  const result = await refreshToken({ userId: USER, refreshToken: current });

  assert.equal(update.mock.callCount(), 1);
  const call = update.mock.calls[0].arguments[0];
  assert.equal(call.oldRefreshToken, current);
  assert.equal(call.newRefreshToken, result.tokens.refreshToken);
  assert.notEqual(result.tokens.refreshToken, current);
});

test("a blocked account cannot refresh", async (t) => {
  const current = issue().refreshToken;
  const { update } = setup(t, {
    current,
    user: { _id: USER, user_status: "blocked" },
  });

  await assert.rejects(refreshToken({ userId: USER, refreshToken: current }), { status: 403 });
  assert.equal(update.mock.callCount(), 0);
});
