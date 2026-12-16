import type { Request, Response } from "express";
import { CREATED, OK } from "../core/success.response.ts";
import { publishNewRequest, publishRequestChanged } from "../realtime/socket.ts";
import { toHelpRequestDto } from "../services/helpRequest.dto.ts";
import helpRequestService, { type NewRequestInput } from "../services/helpRequest.service.ts";

// Behind `authentication`, so `req.user` is set.
// A resend of a request already stored (same clientRequestId) gets that
// request back with 200, and the admins are not told about it twice.
const create = async (req: Request, res: Response) => {
  const { doc, created } = await helpRequestService.create(req.user!.userId, req.body as NewRequestInput);
  const metadata = { request: toHelpRequestDto(doc) };
  if (!created) return new OK({ metadata }).send(res);
  publishNewRequest(doc);
  new CREATED({ metadata }).send(res);
};

const listMine = async (req: Request, res: Response) => {
  const metadata = await helpRequestService.listMine(req.user!.userId);
  new OK({ metadata }).send(res);
};

// A cancelled request has no team on its way, so none is looked up.
const cancel = async (req: Request, res: Response) => {
  const doc = await helpRequestService.cancel(req.user!.userId, String(req.params.id));
  publishRequestChanged(doc, null);
  new OK({ metadata: { request: toHelpRequestDto(doc) } }).send(res);
};

export default { create, listMine, cancel };
