"use strict";

const bcrypt = require("bcrypt");
const crypto = require("crypto");
const userRepo = require("../repositories/user.repository");
const keyTokenService = require("./keyToken.service");
const { createTokenPair, verifyToken } = require("../authentication/authUtils");
const { PASSWORD_PEPPER } = require("../config/auth.config");
const {
  BadRequestError,
  AuthFailureError,
  ForbiddenError,
} = require("../core/error.response");

const SALT_ROUNDS = 10;

// Keys the password with a server-side secret (the "pepper", kept in env,
// never in the DB) before bcrypt, so a leaked DB alone can't be brute-forced.
// HMAC also gives bcrypt a fixed 44-char input, avoiding its 72-byte cutoff.
const pepperPassword = (password) =>
  crypto.createHmac("sha256", PASSWORD_PEPPER).update(password).digest("base64");

const hashPassword = (password) =>
  bcrypt.hash(pepperPassword(password), SALT_ROUNDS);

const verifyPassword = (password, hash) =>
  bcrypt.compare(pepperPassword(password), hash || "");

// Generic message for both "no such email" and "wrong password" -- never
// reveal which one it was, so an attacker can't use it to enumerate emails.
const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password";

const BLOCKED_MESSAGE = "Your account has been blocked. Please contact support.";

const generateKeyPair = () =>
  crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
  });

const sanitizeUser = (user) => ({
  _id: user._id,
  user_name: user.user_name,
  user_email: user.user_email,
  user_avatar: user.user_avatar,
  user_phone: user.user_phone,
});

// Starts a brand new session: fresh RSA key pair + fresh refresh token,
// refreshTokensUsed reset (any previous session on another device is
// implicitly invalidated -- this scaffold supports one active session per
// account, not per device). `remember` rides inside the tokens so a refresh
// keeps the same cookie lifetime the person picked at login.
const issueSession = async (user, { remember = false } = {}) => {
  const { publicKey, privateKey } = generateKeyPair();
  const tokens = createTokenPair(
    { userId: String(user._id), remember },
    publicKey,
    privateKey,
  );
  await keyTokenService.createKeyToken({
    userId: user._id,
    publicKey,
    privateKey,
    refreshToken: tokens.refreshToken,
  });
  return tokens;
};

const signup = async ({ name, email, password, phone = "" }) => {
  const existed = await userRepo.findByEmail(email);
  if (existed) throw new BadRequestError("Email is already in use");

  const hashedPassword = await hashPassword(password);
  const user = await userRepo.create({
    user_name: name,
    user_email: email,
    user_password: hashedPassword,
    user_phone: phone,
  });

  const tokens = await issueSession(user, { remember: true });
  await userRepo.updateById(user._id, { user_lastLoginAt: new Date() });
  return { user: sanitizeUser(user), tokens, remember: true };
};

const signin = async ({ email, password, remember = false }) => {
  const user = await userRepo.findByEmailWithPassword(email);
  if (!user) throw new AuthFailureError(INVALID_CREDENTIALS_MESSAGE);

  if (!(await verifyPassword(password, user.user_password))) {
    throw new AuthFailureError(INVALID_CREDENTIALS_MESSAGE);
  }

  if (user.user_status === "blocked") throw new ForbiddenError(BLOCKED_MESSAGE);

  const tokens = await issueSession(user, { remember });
  await userRepo.updateById(user._id, { user_lastLoginAt: new Date() });
  return { user: sanitizeUser(user), tokens, remember };
};

const logout = (keyStore) => keyTokenService.removeKeyById(keyStore._id);

// Exchanges a refresh token for a new pair. A refresh token that was already
// exchanged is reused only by a thief, so it ends the whole session.
const refreshToken = async ({ userId, refreshToken: token }) => {
  if (!userId || !token) throw new AuthFailureError("Missing client id or refresh token");

  const keyStore = await keyTokenService.findByUserID(userId);
  if (!keyStore) throw new AuthFailureError("Invalid session");

  // Reuse of an already-rotated refresh token is a strong signal the token
  // was stolen -- kill the whole session instead of silently continuing.
  if (keyStore.refreshTokensUsed.includes(token)) {
    await keyTokenService.removeKeyById(keyStore._id);
    throw new ForbiddenError(
      "Invalid session. Please log in again",
    );
  }
  if (keyStore.refreshToken !== token) {
    throw new AuthFailureError("Invalid refresh token");
  }

  let decoded;
  try {
    decoded = await verifyToken(token, keyStore.publicKey);
  } catch (error) {
    throw new AuthFailureError("Invalid or expired refresh token");
  }
  if (decoded.userId !== String(userId)) {
    throw new AuthFailureError("Invalid refresh token");
  }

  const user = await userRepo.findById(userId);
  if (!user) throw new AuthFailureError("Account not found");
  if (user.user_status === "blocked") throw new ForbiddenError(BLOCKED_MESSAGE);

  const remember = decoded.remember !== false;
  const tokens = createTokenPair(
    { userId: String(userId), remember },
    keyStore.publicKey,
    keyStore.privateKey,
  );
  await keyTokenService.updateRefreshToken({
    userId,
    oldRefreshToken: token,
    newRefreshToken: tokens.refreshToken,
  });

  return { user: sanitizeUser(user), tokens, remember };
};

module.exports = {
  signup,
  signin,
  logout,
  refreshToken,
  sanitizeUser,
};
