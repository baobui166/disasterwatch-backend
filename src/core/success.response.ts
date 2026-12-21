import type { Response } from "express";

interface SuccessInit {
  message?: string;
  metadata?: object;
}

// Every successful answer has this shape: { message, status, metadata }.
class SuccessResponse {
  message: string;
  status: number;
  metadata: object;

  constructor({ message, metadata = {} }: SuccessInit, status: number, defaultMessage: string) {
    this.message = message || defaultMessage;
    this.status = status;
    this.metadata = metadata;
  }

  send(res: Response) {
    return res.status(this.status).json(this);
  }
}

export class OK extends SuccessResponse {
  constructor(init: SuccessInit) {
    super(init, 200, "Success");
  }
}

export class CREATED extends SuccessResponse {
  constructor(init: SuccessInit) {
    super(init, 201, "Created");
  }
}
