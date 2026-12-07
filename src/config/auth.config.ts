import { readDuration } from "./env.ts";

// No fallback on purpose: changing the pepper later makes every existing
// password hash unverifiable, so it must be set explicitly, once.
const readRequired = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var ${name}`);
  return value;
};

export const ACCESS_TOKEN_TTL_MS = readDuration("ACCESS_TOKEN_EXPIRES_IN", "2h");
export const REFRESH_TOKEN_TTL_MS = readDuration("REFRESH_TOKEN_EXPIRES_IN", "1d");
export const PASSWORD_PEPPER = readRequired("PASSWORD_PEPPER");
