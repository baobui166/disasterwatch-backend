// True for a 24-hex-char MongoDB ObjectId string, in lowercase as the server
// writes it. Check ids that come from headers before querying with them:
// Mongoose throws a CastError on anything else, which would otherwise surface
// as a 500 with its internals. Lowercase only, so an id that passed can be
// compared as a string with `String(someObjectId)`.
export const isObjectId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{24}$/.test(value);
