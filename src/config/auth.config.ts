import ms, { type StringValue } from "ms";

// Durations accept the same format as the `ms` package: "15m", "2h", "1d"...
const readDuration = (name: string, fallback: string): number => {
  const raw = process.env[name] || fallback;
  const value = ms(raw as StringValue);
  if (typeof value !== "number" || !(value > 0)) {
    throw new Error(`${name} must be a duration like "2h" or "1d", got "${raw}"`);
  }
  return value;
};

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
