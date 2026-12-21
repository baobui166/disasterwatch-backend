import myLogger from "../logger/myLogger.log.ts";

export class ErrorResponse extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    myLogger.error(this.message, this.constructor.name);
  }

  // Names the error for clients (see error.codes.ts):
  // `throw new BadRequestError("...").withCode(ERROR_CODES.SOME_CODE)`.
  withCode(code: string): this {
    this.code = code;
    return this;
  }

  // Facts a client may show next to the code, e.g. who clashes. Display data
  // only (names), never contact details or internals.
  withDetails(details: Record<string, unknown>): this {
    this.details = details;
    return this;
  }
}

export class BadRequestError extends ErrorResponse {
  constructor(message = "Bad Request") {
    super(message, 400);
  }
}

export class AuthFailureError extends ErrorResponse {
  constructor(message = "Unauthorized") {
    super(message, 401);
  }
}

export class ForbiddenError extends ErrorResponse {
  constructor(message = "Forbidden") {
    super(message, 403);
  }
}

export class NotFoundError extends ErrorResponse {
  constructor(message = "Not Found") {
    super(message, 404);
  }
}

export class ConflictRequestError extends ErrorResponse {
  constructor(message = "Conflict") {
    super(message, 409);
  }
}
