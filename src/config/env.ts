import ms, { type StringValue } from "ms";

// Readers for optional env vars with a fallback. Each one throws on a value it
// cannot read, so a typo stops the server at start instead of misbehaving later.

// Durations accept the same format as the `ms` package: "15m", "2h", "1d"...
export const readDuration = (name: string, fallback: string): number => {
  const raw = process.env[name] || fallback;
  const value = ms(raw as StringValue);
  if (typeof value !== "number" || !(value > 0)) {
    throw new Error(`${name} must be a duration like "2h" or "1d", got "${raw}"`);
  }
  return value;
};

export const readNumber = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a number, got "${raw}"`);
  }
  return value;
};

// Whole counts from 0 up, such as how many proxies stand in front of the server.
export const readCount = (name: string, fallback: number): number => {
  const value = readNumber(name, fallback);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number from 0 up, got "${process.env[name]}"`);
  }
  return value;
};

export const readBoolean =(name: string, fallback: boolean): boolean => {
  const raw = process.env[name];
  if (!raw) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be "true" or "false", got "${raw}"`);
};
