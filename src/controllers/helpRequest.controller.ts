import type { Request, Response } from "express";
import { CREATED, OK } from "../core/success.response.ts";
import { publishNewRequest, publishRequestUpdated } from "../realtime/socket.ts";
import helpRequestService, { type NewRequestInput } from "../services/helpRequest.service.ts";

// Behind `authentication`, so `req.user` is set.
const create = async (req: Request, res: Response) => {
  const request = await helpRequestService.create(req.user!.userId, req.body as NewRequestInput);
  publishNewRequest(request);
  new CREATED({ metadata: { request } }).send(res);
};

const listMine = async (req: Request, res: Response) => {
  const metadata = await helpRequestService.listMine(req.user!.userId);
  new OK({ metadata }).send(res);
};

const cancel = async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  const request = await helpRequestService.cancel(userId, String(req.params.id));
  publishRequestUpdated(userId, request);
  new OK({ metadata: { request } }).send(res);
};

export default { create, listMine, cancel };
