import crypto from "node:crypto";
import bcrypt from "bcrypt";
import userRepo from "../repositories/user.repository.ts";
import keyTokenService from "./keyToken.service.ts";
import { createTokenPair, verifyToken, type TokenPayload } from "../authentication/authUtils.ts";
import { PASSWORD_PEPPER } from "../config/auth.config.ts";
import {
  BadRequestError,
  AuthFailureError,
  ForbiddenError,
} from "../core/error.response.ts";
import ERROR_CODES from "../core/error.codes.ts";
import type { UserDoc } from "../model/user.model.ts";
import {
  passwordIssue,
  type LoginInput,
  type RegisterInput,
  type UpdateMeInput,
} from "../validations/auth.validation.ts";

const SALT_ROUNDS = 10;

// Keys the password with a server-side secret (the "pepper", kept in env,
// never in the DB) before bcrypt, so a leaked DB alone can't be brute-forced.
// HMAC also gives bcrypt a fixed 44-char input, avoiding its 72-byte cutoff.
const pepperPassword = (password: string) =>
  crypto.createHmac("sha256", PASSWORD_PEPPER).update(password).digest("base64");

const hashPassword = (password: string) =>
  bcrypt.hash(pepperPassword(password), SALT_ROUNDS);

const verifyPassword = (password: string, hash?: string | null) =>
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

// What the API tells the app about an account (never the password hash).
const sanitizeUser = (user: Pick<UserDoc, "_id" | "name" | "email" | "phone" | "role">) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
});

// Starts a brand new session: fresh RSA key pair + fresh refresh token,
// refreshTokensUsed reset (any previous session on another device is
// implicitly invalidated -- this scaffold supports one active session per
// account, not per device). `remember` rides inside the tokens so a refresh
// keeps the same cookie lifetime the person picked at login.
const issueSession = async (
  user: Pick<UserDoc, "_id">,
  { remember = false }: { remember?: boolean } = {},
) => {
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

const register = async ({ name, email, password, phone }: RegisterInput) => {
  const existed = await userRepo.findByEmail(email);
  if (existed) throw new BadRequestError("Email is already in use");

  const hashedPassword = await hashPassword(password);
  const user = await userRepo.create({
    name,
    email,
    passwordHash: hashedPassword,
    phone,
  });

  const tokens = await issueSession(user, { remember: true });
  await userRepo.updateById(user._id, { lastLoginAt: new Date() });
  return { user: sanitizeUser(user), tokens, remember: true };
};

const login = async ({ email, password, remember = false }: LoginInput) => {
  const user = await userRepo.findByEmailWithPassword(email);
  if (!user) throw new AuthFailureError(INVALID_CREDENTIALS_MESSAGE);

  if (!(await verifyPassword(password, user.passwordHash))) {
    throw new AuthFailureError(INVALID_CREDENTIALS_MESSAGE);
  }

  if (user.isBanned) throw new ForbiddenError(BLOCKED_MESSAGE);

  const tokens = await issueSession(user, { remember });
  await userRepo.updateById(user._id, { lastLoginAt: new Date() });
  return { user: sanitizeUser(user), tokens, remember };
};

const logout = (keyStore: NonNullable<Express.Request["keyStore"]>) =>
  keyTokenService.removeKeyById(keyStore._id);

// Exchanges a refresh token for a new pair. A refresh token that was already
// exchanged is reused only by a thief, so it ends the whole session.
const refreshToken = async ({
  userId,
  refreshToken: token,
}: {
  userId?: string;
  refreshToken?: string;
}) => {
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

  let decoded: TokenPayload;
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
  if (user.isBanned) throw new ForbiddenError(BLOCKED_MESSAGE);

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

// Saves the account page in one go: the name and phone number, and the
// password when a new one is given. Changing the password needs the current
// one, and starts a new session, so every other device signed in to the
// account is signed out (`tokens` is then this device's new pair). Nothing is
// saved when any check fails. A wrong current password is a 400, not a 401:
// the person is signed in, and the app treats a 401 as an expired session.
const updateMe = async (
  userId: string,
  { name, phone, currentPassword, newPassword }: UpdateMeInput,
  { remember = false }: { remember?: boolean } = {},
) => {
  if (newPassword === undefined || currentPassword === undefined) {
    const user = await userRepo.updateById(userId, { name, phone });
    if (!user) throw new AuthFailureError("Account not found");
    return { user: sanitizeUser(user), tokens: null, remember };
  }

  const account = await userRepo.findByIdWithPassword(userId);
  if (!account) throw new AuthFailureError("Account not found");
  if (!(await verifyPassword(currentPassword, account.passwordHash))) {
    throw new BadRequestError("Current password is incorrect").withCode(ERROR_CODES.WRONG_PASSWORD);
  }
  if (newPassword === currentPassword) {
    throw new BadRequestError("New password must be different from the current one").withCode(
      ERROR_CODES.SAME_PASSWORD,
    );
  }
  const issue = passwordIssue(newPassword, account.email);
  if (issue) throw new BadRequestError(issue);

  const user = await userRepo.updateById(userId, {
    name,
    phone,
    passwordHash: await hashPassword(newPassword),
  });
  if (!user) throw new AuthFailureError("Account not found");
  const tokens = await issueSession(user, { remember });
  return { user: sanitizeUser(user), tokens, remember };
};

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  register,
  login,
  logout,
  refreshToken,
  updateMe,
  sanitizeUser,
};
