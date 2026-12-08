// Stable names for errors a client has to tell apart. The message beside a
// code is English text for developers and logs; the frontend shows its own
// translated text for the code, so a message can be reworded freely.
//
// Add one here when a module first needs it, and throw it with
// `new NotFoundError("...").withCode(ERROR_CODES.EVENT_NOT_FOUND)`.
const ERROR_CODES = {
  EVENT_NOT_FOUND: "EVENT_NOT_FOUND",
  // The account already has as many open help requests as it may (details.limit).
  OPEN_REQUESTS_LIMIT: "OPEN_REQUESTS_LIMIT",
  // No such help request among the account's own.
  REQUEST_NOT_FOUND: "REQUEST_NOT_FOUND",
  // The request is no longer being handled (completed, rejected or cancelled).
  REQUEST_NOT_OPEN: "REQUEST_NOT_OPEN",
} as const satisfies Record<string, string>;

export default ERROR_CODES;
