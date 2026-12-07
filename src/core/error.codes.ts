// Stable names for errors a client has to tell apart. The message beside a
// code is English text for developers and logs; the frontend shows its own
// translated text for the code, so a message can be reworded freely.
//
// Add one here when a module first needs it, and throw it with
// `new NotFoundError("...").withCode(ERROR_CODES.EVENT_NOT_FOUND)`.
const ERROR_CODES = {
  EVENT_NOT_FOUND: "EVENT_NOT_FOUND",
} as const satisfies Record<string, string>;

export default ERROR_CODES;
