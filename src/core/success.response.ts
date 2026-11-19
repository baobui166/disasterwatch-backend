import type { Response } from "express";

const StatusCode = {
  OK: 200,
  CREATED: 201,
} as const;

const ReasonStatusCode = {
  OK: "Success",
  CREATED: "Created",
} as const;

interface SuccessResponseInit {
  message?: string;
  statusCode?: number;
  reasonStatusCode?: string;
  metadata?: object;
}

export class SuccessResponse {
  message: string;
  status: number;
  metadata: object;

  constructor({
    message,
    statusCode = StatusCode.OK,
    reasonStatusCode = ReasonStatusCode.OK,
    metadata = {},
  }: SuccessResponseInit) {
    this.message = !message ? reasonStatusCode : message;
    this.status = statusCode;
    this.metadata = metadata;
  }

  send(res: Response, headers = {}) {
    return res.status(this.status).json(this);
  }
}

export class OK extends SuccessResponse {
  constructor({ message, metadata }: { message?: string; metadata?: object }) {
    super({ message, metadata });
  }
}

export class CREATED extends SuccessResponse {
  options?: unknown;

  constructor({
    options,
    message,
    statusCode = StatusCode.CREATED,
    reasonStatusCode = ReasonStatusCode.CREATED,
    metadata,
  }: SuccessResponseInit & { options?: unknown }) {
    super({ message, statusCode, reasonStatusCode, metadata });
    this.options = options;
  }
}
