import type { Request, Response } from "express";
import { CREATED, OK } from "../core/success.response.ts";
import { publishNewRequest, publishRequestChanged } from "../realtime/socket.ts";
import { toHelpRequestDto } from "../services/helpRequest.dto.ts";
import helpRequestService, { type NewRequestInput } from "../services/helpRequest.service.ts";

// Behind `authentication`, so `req.user` is set.
const create = async (req: Request, res: Response) => {
  const doc = await helpRequestService.create(req.user!.userId, req.body as NewRequestInput);
  publishNewRequest(doc);
  new CREATED({ metadata: { request: toHelpRequestDto(doc) } }).send(res);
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
