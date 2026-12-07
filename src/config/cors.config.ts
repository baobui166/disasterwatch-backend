// The frontend origins allowed to call the API and to open the realtime
// socket, from ALLOWED_ORIGINS (comma separated).
export const ALLOWED_ORIGINS: string[] = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
