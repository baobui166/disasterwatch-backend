import type { Request, Response } from "express";
import { OK } from "../core/success.response.ts";
import type { EventListFilter } from "../repositories/disasterEvent.repository.ts";
import eventService from "../services/event.service.ts";

// Public data that changes every few minutes and that many people read: let
// browsers and proxies reuse an answer for a minute.
const cacheForAMinute = (res: Response) => res.set("Cache-Control", "public, max-age=60");

const list = async (req: Request, res: Response) => {
  const metadata = await eventService.list(req.validatedQuery as EventListFilter);
  cacheForAMinute(res);
  new OK({ metadata }).send(res);
};

const getById = async (req: Request, res: Response) => {
  const event = await eventService.getById(String(req.params.id));
  cacheForAMinute(res);
  new OK({ metadata: { event } }).send(res);
};

const lastSync = async (req: Request, res: Response) => {
  const metadata = await eventService.lastSync();
  cacheForAMinute(res);
  new OK({ metadata }).send(res);
};

export default { list, getById, lastSync };
