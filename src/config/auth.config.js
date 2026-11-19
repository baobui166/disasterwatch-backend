"use strict";

const ms = require("ms");

// Durations accept the same format as the `ms` package: "15m", "2h", "1d"...
const readDuration = (name, fallback) => {
  const raw = process.env[name] || fallback;
  const value = ms(raw);
  if (typeof value !== "number" || value <= 0) {
    throw new Error(`${name} must be a duration like "2h" or "1d", got "${raw}"`);
  }
  return value;
};

// No fallback on purpose: changing the pepper later makes every existing
// password hash unverifiable, so it must be set explicitly, once.
const readRequired = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var ${name}`);
  return value;
};

module.exports = {
  ACCESS_TOKEN_TTL_MS: readDuration("ACCESS_TOKEN_EXPIRES_IN", "2h"),
  REFRESH_TOKEN_TTL_MS: readDuration("REFRESH_TOKEN_EXPIRES_IN", "1d"),
  PASSWORD_PEPPER: readRequired("PASSWORD_PEPPER"),
};
