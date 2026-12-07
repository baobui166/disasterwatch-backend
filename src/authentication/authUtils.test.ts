import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Request } from "express";
import { afterEach, test, vi } from "vitest";
import keyTokenService from "../services/keyToken.service.ts";
import userModel from "../model/user.model.ts";
import { authentication, createTokenPair } from "./authUtils.ts";

const ID = "a".repeat(24);
const OTHER = "b".repeat(24);
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
const token = (userId = ID) =>
  createTokenPair({ userId }, publicKey, privateKey).accessToken;

afterEach(() => {
  vi.restoreAllMocks();
});

// Model.findById(id).select(...).lean() resolving to `doc`.
const found = (doc: object | null) => () => ({ select: () => ({ lean: async () => doc }) });
const userIs = (doc: object | null) =>
  vi.spyOn(userModel, "findById").mockImplementation(found(doc) as never);

// Runs a middleware and returns what it passed to next(): an error, or undefined.
const run = (req: Partial<Request>) =>
  new Promise<{ status?: number } | undefined>((resolve) =>
    authentication(req as Request, {} as never, (error?: unknown) =>
      resolve(error as { status?: number } | undefined),
    ),
  );

const withKeys = () =>
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({ _id: "k", publicKey } as never);

test("a valid session passes and sets req.user and req.keyStore", async () => {
  withKeys();
  userIs({ isBanned: false, role: "citizen" });
  const req: Partial<Request> = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal(await run(req), undefined);
  assert.equal(req.user?.userId, ID);
  assert.equal(req.keyStore?._id, "k");
});

test("the role comes from the database, so a promotion applies at once", async () => {
  withKeys();
  userIs({ isBanned: false, role: "admin" });
  const req: Partial<Request> = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal(await run(req), undefined);
  assert.equal(req.user?.role, "admin");
});

test("the Authorization header works when there is no cookie", async () => {
  withKeys();
  userIs({ isBanned: false, role: "citizen" });
  const req: Partial<Request> = { headers: { "x-client-id": ID, authorization: `Bearer ${token()}` } };

  assert.equal(await run(req), undefined);
});

test("a missing or malformed x-client-id is refused before any lookup", async () => {
  const lookup = withKeys();
  for (const headers of [{}, { "x-client-id": "not-an-id" }]) {
    const error = await run({ headers, cookies: { accessToken: token() } });
    assert.equal(error?.status, 401);
  }
  assert.equal(lookup.mock.calls.length, 0);
});

test("no stored session answers 404", async () => {
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue(null);
  const req: Partial<Request> = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal((await run(req))?.status, 404);
});

test("a token issued for another account is refused", async () => {
  withKeys();
  userIs({ isBanned: false, role: "citizen" });
  const req: Partial<Request> = { headers: { "x-client-id": ID }, cookies: { accessToken: token(OTHER) } };

  assert.equal((await run(req))?.status, 401);
  assert.equal(req.user, undefined);
});

test("a blocked account is refused at once, even with a valid session", async () => {
  withKeys();
  userIs({ isBanned: true, role: "citizen" });
  const req: Partial<Request> = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal((await run(req))?.status, 403);
});

test("a token for an account that no longer exists is refused", async () => {
  withKeys();
  userIs(null);
  const req: Partial<Request> = { headers: { "x-client-id": ID }, cookies: { accessToken: token() } };

  assert.equal((await run(req))?.status, 401);
});
