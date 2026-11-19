"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
// The auth module insists on this at load time; the value does not matter here.
process.env.PASSWORD_PEPPER ??= "test-pepper";
const keyTokenService = require("../services/keyToken.service");
const userModel = require("../model/user.model");
const { authentication, createTokenPair } = require("./authUtils");

const ID = "a".repeat(24);
const OTHER = "b".repeat(24);
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
const token = (userId = ID) =>
  createTokenPair({ userId }, publicKey, privateKey).accessToken;

// Model.findById(id).select(...).lean() resolving to `doc`.
const found = (doc) => () => ({ select: () => ({ lean: async () => doc }) });

// Runs a middleware and returns what it passed to next(): an error, or undefined.
const run = (middleware, req) =>
  new Promise((resolve) => middleware(req, {}, (error) => resolve(error)));

const withKeys = (t) =>
  t.mock.method(keyTokenService, "findByUserID", async () => ({ _id: "k", publicKey }));

test("a valid session passes and sets req.user and req.keyStore", async (t) => {
  withKeys(t);
  t.mock.method(userModel, "findById", found({ user_status: "active" }));
  const req = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal(await run(authentication, req), undefined);
  assert.equal(req.user.userId, ID);
  assert.equal(req.keyStore._id, "k");
});

test("the Authorization header works when there is no cookie", async (t) => {
  withKeys(t);
  t.mock.method(userModel, "findById", found({ user_status: "active" }));
  const req = { headers: { "x-client-id": ID, authorization: `Bearer ${token()}` } };

  assert.equal(await run(authentication, req), undefined);
});

test("a missing or malformed x-client-id is refused before any lookup", async (t) => {
  const lookup = withKeys(t);
  for (const headers of [{}, { "x-client-id": "not-an-id" }]) {
    const error = await run(authentication, { headers, cookies: { accessToken: token() } });
    assert.equal(error.status, 401);
  }
  assert.equal(lookup.mock.callCount(), 0);
});

test("no stored session answers 404", async (t) => {
  t.mock.method(keyTokenService, "findByUserID", async () => null);
  const req = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal((await run(authentication, req)).status, 404);
});

test("a token issued for another account is refused", async (t) => {
  withKeys(t);
  t.mock.method(userModel, "findById", found({ user_status: "active" }));
  const req = { headers: { "x-client-id": ID }, cookies: { accessToken: token(OTHER) } };

  assert.equal((await run(authentication, req)).status, 401);
  assert.equal(req.user, undefined);
});

test("a blocked account is refused at once, even with a valid session", async (t) => {
  withKeys(t);
  t.mock.method(userModel, "findById", found({ user_status: "blocked" }));
  const req = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal((await run(authentication, req)).status, 403);
});

test("a token for an account that no longer exists is refused", async (t) => {
  withKeys(t);
  t.mock.method(userModel, "findById", found(null));
  const req = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal((await run(authentication, req)).status, 401);
});
