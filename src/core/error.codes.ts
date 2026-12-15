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
  // An admin asked for a change of status the lifecycle does not allow from
  // the status they named (details.from, details.to).
  TRANSITION_NOT_ALLOWED: "TRANSITION_NOT_ALLOWED",
  // The request is no longer in the status the admin saw: someone else
  // changed it first (details.status is what it is now).
  REQUEST_STATUS_CHANGED: "REQUEST_STATUS_CHANGED",
  TEAM_NOT_FOUND: "TEAM_NOT_FOUND",
  // The team cannot take the request (details.reason: "inactive" or "full").
  TEAM_UNAVAILABLE: "TEAM_UNAVAILABLE",
  USER_NOT_FOUND: "USER_NOT_FOUND",
  // Admins, the one asking included, are never blocked or unblocked here.
  CANNOT_BAN_ADMIN: "CANNOT_BAN_ADMIN",
  // Changing the password: the current one given is not the account's.
  WRONG_PASSWORD: "WRONG_PASSWORD",
  // Changing the password: the new one is the current one.
  SAME_PASSWORD: "SAME_PASSWORD",
} as const satisfies Record<string, string>;

export default ERROR_CODES;
