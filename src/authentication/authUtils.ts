import crypto from "node:crypto";
import JWT, { type JwtPayload } from "jsonwebtoken";
import { asyncHandler } from "../helper/asyncHandler.ts";
import { isObjectId } from "../helper/objectId.ts";
import {
  AuthFailureError,
  NotFoundError,
  ForbiddenError,
} from "../core/error.response.ts";
import keyTokenService from "../services/keyToken.service.ts";
import userModel from "../model/user.model.ts";
import {
  ACCESS_TOKEN_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
} from "../config/auth.config.ts";

// What both tokens carry.
export interface TokenPayload {
  userId: string;
  remember?: boolean;
}

// Both tokens live in httpOnly cookies so page scripts (and any XSS) can
// never read them; the browser attaches them to every request itself.
export const ACCESS_TOKEN_COOKIE = "accessToken";
export const REFRESH_TOKEN_COOKIE = "refreshToken";

// Header names read on every authenticated request.
const HEADER = {
  CLIENT_ID: "x-client-id",
};

// Accepts either "Bearer <token>" or a raw token string in the
// Authorization header, and returns just the token part.
const getBearerToken = (authorization = ""): string | null => {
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
export const createTokenPair = (
  payload: TokenPayload,
  publicKey: string,
  privateKey: string,
) => {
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
//  5. Re-check the account's current state in the DB (banned, role), since
//     the token itself can't reflect changes made after it was issued.
//  6. Attach req.keyStore and req.user, and continue.
export const authentication = asyncHandler(async (req, res, next) => {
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
    getBearerToken(req.headers.authorization);
  if (!accessToken) throw new AuthFailureError("Missing access token");

  let decoded: TokenPayload;
  try {
    // Restricting to RS256 blocks the classic "algorithm confusion" JWT
    // attack, where a forged token declares alg:"HS256" and gets verified
    // using the public key as if it were an HMAC secret.
    decoded = JWT.verify(accessToken, keyStore.publicKey, {
      algorithms: ["RS256"],
    }) as JwtPayload & TokenPayload;

    if (userId !== decoded.userId)
      throw new AuthFailureError("Access token does not match this account");
  } catch (error) {
    // Normalize every JWT failure (expired, malformed, wrong signature...)
    // into one generic message, so we never leak verification internals.
    if (error instanceof AuthFailureError) throw error;

    throw new AuthFailureError("Invalid or expired access token");
  }

  const user = await userModel.findById(decoded.userId).select("isBanned role").lean();
  if (!user) throw new AuthFailureError("Account not found");
  if (user.isBanned) {
    throw new ForbiddenError(
      "Your account has been blocked. Please contact support.",
    );
  }

  req.keyStore = keyStore;
  // The role comes from the database, like the ban: a change applies at once.
  req.user = { userId: decoded.userId, remember: decoded.remember, role: user.role };
  return next();
});

// Thin wrapper around JWT.verify, exported for callers that only need to
// verify a token (e.g. the refresh-token endpoint) without the rest of the
// middleware's checks. `keySerect` is the RSA public key
// matching whatever private key signed the token.
export const verifyToken = async (token: string, keySerect: string) => {
  return JWT.verify(token, keySerect, { algorithms: ["RS256"] }) as JwtPayload & TokenPayload;
};

