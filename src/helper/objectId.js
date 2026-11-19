"use strict";

// True for a 24-hex-char MongoDB ObjectId string. Check ids that come from
// headers before querying with them: Mongoose throws a CastError on
// anything else, which would otherwise surface as a 500 with its internals.
const isObjectId = (value) =>
  typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);

module.exports = { isObjectId };
