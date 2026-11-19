// Stable names for errors a client has to tell apart. The message beside a
// code is English text for developers and logs; the frontend shows its own
// translated text for the code, so a message can be reworded freely.
//
// No code is in use yet. Add one here when a module first needs it, e.g.
//   REPORT_NOT_FOUND: "REPORT_NOT_FOUND",
// and throw it with `new NotFoundError("...").withCode(ERROR_CODES.REPORT_NOT_FOUND)`.
const ERROR_CODES: Record<string, string> = {};

export default ERROR_CODES;
