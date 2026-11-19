"use strict";
const crypto = require("crypto");
const JWT = require("jsonwebtoken");
const { asyncHandler } = require("../helper/asyncHandler");
const { isObjectId } = require("../helper/objectId");
const {
  AuthFailureError,
  NotFoundError,
  ForbiddenError,
} = require("../core/error.response");
const keyTokenService = require("../services/keyToken.service");
const userModel = require("../model/user.model");
const {
  ACCESS_TOKEN_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
} = require("../config/auth.config");

// Both tokens live in httpOnly cookies so page scripts (and any XSS) can
// never read them; the browser attaches them to every request itself.
const ACCESS_TOKEN_COOKIE = "accessToken";
const REFRESH_TOKEN_COOKIE = "refreshToken";

// Header names read on every authenticated request.
const HEADER = {
  CLIENT_ID: "x-client-id",
  AUTHORIZATION: "authorization",
};

// Accepts either "Bearer <token>" or a raw token string in the
// Authorization header, and returns just the token part.
const getBearerToken = (authorization = "") => {
  if (!authorization) return null;
  const [scheme, token] = authorization.split(" ");
  if (/^Bearer$/i.test(scheme) && token) return token;
  return authorization;
};

// Issues a short-lived access token and a longer-lived refresh token for
// the same payload (typically { userId, ... }), both signed with RS256:
// `privateKey` (kept server-side, in keyStore) signs the tokens, and the
// matching `publicKey` is what the authentication middleware below uses to
// verify them. Only the private key can forge a valid signature, so the public
// key can be handed out (e.g. stored per-account in keyStore) without
// letting anyone mint their own tokens.
//
// Each token gets its own random `jti` -- without it, two tokens signed
// with the same payload within the same second (e.g. two refreshes in
// quick succession) are byte-for-byte identical, since `iat` only has
// 1-second resolution. That would make a freshly-issued refresh token
// collide with the very one just marked "used", falsely triggering the
// refresh-token-reuse (theft) detection in auth.service.refreshToken.
const createTokenPair = (payload, publicKey, privateKey) => {
  const accessToken = JWT.sign(
    { ...payload, jti: crypto.randomUUID() },
    privateKey,
    { algorithm: "RS256", expiresIn: ACCESS_TOKEN_TTL_MS / 1000 },
  );

  const refreshToken = JWT.sign(
    { ...payload, jti: crypto.randomUUID() },
    privateKey,
    { algorithm: "RS256", expiresIn: REFRESH_TOKEN_TTL_MS / 1000 },
  );

  return { accessToken, refreshToken };
};

// Verifies the caller's access token and attaches the result to the request.
// Steps:
//  1. Read the caller's user id from the x-client-id header.
//  2. Look up that user's stored key pair (keyStore) -- this is what the
//     access token must have been signed with to be considered valid.
//  3. Read the access token from the cookie (or Authorization).
//  4. Verify the token against keyStore.publicKey and cross-check that
//     the token's userId matches the header (so a token issued for account A
//     can't be replayed with account B's id).
//  5. Re-check the account's current state in the DB (blocked), since
//     the token itself can't reflect changes made after it was issued.
//  6. Attach req.keyStore and req.user, and continue.
const authentication = asyncHandler(async (req, res, next) => {
  const userId = req.headers[HEADER.CLIENT_ID];
  if (!isObjectId(userId)) {
    throw new AuthFailureError(`Missing or invalid ${HEADER.CLIENT_ID} header`);
  }

  const keyStore = await keyTokenService.findByUserID(userId, "publicKey");
  if (!keyStore) {
    throw new NotFoundError("Session not found. Please log in again");
  }

  // Cookie first (browser); the Authorization header still works for
  // non-browser clients such as Postman.
  const accessToken =
    req.cookies?.[ACCESS_TOKEN_COOKIE] ||
    getBearerToken(req.headers[HEADER.AUTHORIZATION]);
  if (!accessToken) throw new AuthFailureError("Missing access token");

  let decoded;
  try {
    // Restricting to RS256 blocks the classic "algorithm confusion" JWT
    // attack, where a forged token declares alg:"HS256" and gets verified
    // using the public key as if it were an HMAC secret.
    decoded = JWT.verify(accessToken, keyStore.publicKey, {
      algorithms: ["RS256"],
    });

    if (userId !== decoded.userId)
      throw new AuthFailureError("Access token does not match this account");
  } catch (error) {
    // Normalize every JWT failure (expired, malformed, wrong signature...)
    // into one generic message, so we never leak verification internals.
    if (error instanceof AuthFailureError) throw error;

    throw new AuthFailureError("Invalid or expired access token");
  }

  const user = await userModel.findById(decoded.userId).select("user_status").lean();
  if (!user) throw new AuthFailureError("Account not found");
  if (user.user_status === "blocked") {
    throw new ForbiddenError(
      "Your account has been blocked. Please contact support.",
    );
  }

  req.keyStore = keyStore;
  req.user = decoded;
  return next();
});

// Thin wrapper around JWT.verify, exported for callers that only need to
// verify a token (e.g. the refresh-token endpoint) without the rest of the
// middleware's checks. `keySerect` is the RSA public key
// matching whatever private key signed the token.
const verifyToken = async (token, keySerect) => {
  return JWT.verify(token, keySerect, { algorithms: ["RS256"] });
};

module.exports = {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  createTokenPair,
  authentication,
  verifyToken,
};
