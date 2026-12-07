import myLogger from "../logger/myLogger.log.ts";
import { ReasonPhrases, StatusCodes } from "../utils/httpStatusCode.ts";

export class ErrorResponse extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;

    // myLogger's second arg is a context string, or a
    // [context, req, metadata] array -- NOT a plain object.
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

export class ConflictRequestError extends ErrorResponse {
  constructor(
    message: string = ReasonPhrases.CONFLICT,
    statusCode: number = StatusCodes.CONFLICT,
  ) {
    super(message, statusCode);
  }
}

export class BadRequestError extends ErrorResponse {
  constructor(
    message: string = ReasonPhrases.BAD_REQUEST,
    statusCode: number = StatusCodes.BAD_REQUEST,
  ) {
    super(message, statusCode);
  }
}

export class AuthFailureError extends ErrorResponse {
  constructor(
    message: string = ReasonPhrases.UNAUTHORIZED,
    statusCode: number = StatusCodes.UNAUTHORIZED,
  ) {
    super(message, statusCode);
  }
}

export class NotFoundError extends ErrorResponse {
  constructor(
    message: string = ReasonPhrases.NOT_FOUND,
    statusCode: number = StatusCodes.NOT_FOUND,
  ) {
    super(message, statusCode);
  }
}

export class ForbiddenError extends ErrorResponse {
  constructor(
    message: string = ReasonPhrases.FORBIDDEN,
    statusCode: number = StatusCodes.FORBIDDEN,
  ) {
    super(message, statusCode);
  }
}

// error redis
export class RedisErrorResponse extends ErrorResponse {
  constructor(
    message: string = ReasonPhrases.INTERNAL_SERVER_ERROR,
    statusCode: number = StatusCodes.INTERNAL_SERVER_ERROR,
  ) {
    super(message, statusCode);
  }
}
