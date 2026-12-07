import ERROR_CODES from "../core/error.codes.ts";
import { NotFoundError } from "../core/error.response.ts";
import { EVENT_SOURCES, type DisasterEventDoc, type EventSource } from "../model/disasterEvent.model.ts";
import eventRepo, { type EventListFilter } from "../repositories/disasterEvent.repository.ts";
import statusRepo from "../repositories/syncStatus.repository.ts";

const MAX_EVENTS = 500;

// What the API sends for one event: every field present, `null` when unknown,
// so the app does not have to tell "missing" from "undefined".
export const toEventDto = (doc: DisasterEventDoc) => ({
  id: String(doc._id),
  source: doc.source,
  type: doc.type,
  alertLevel: doc.alertLevel,
  title: doc.title,
  description: doc.description ?? null,
  country: doc.country ?? null,
  severity: doc.severity ?? null,
  location: doc.location,
  zones: doc.zones ?? [],
  startedAt: doc.startedAt,
  endedAt: doc.endedAt ?? null,
  sourceUpdatedAt: doc.sourceUpdatedAt,
  sourceUrl: doc.sourceUrl ?? null,
});

export type EventDto = ReturnType<typeof toEventDto>;

// Asks for one more than it returns, to know whether there were more.
const list = async (filter: EventListFilter) => {
  const docs = await eventRepo.list(filter, MAX_EVENTS + 1);
  return {
    events: docs.slice(0, MAX_EVENTS).map(toEventDto),
    truncated: docs.length > MAX_EVENTS,
  };
};

const getById = async (id: string): Promise<EventDto> => {
  const doc = await eventRepo.findById(id);
  if (!doc) throw new NotFoundError("Event not found").withCode(ERROR_CODES.EVENT_NOT_FOUND);
  return toEventDto(doc);
};

// Every source, even one that has never synced, so the app can say which is down.
// `ok`: the last attempt succeeded.
const lastSync = async () => {
  const statuses = new Map((await statusRepo.findAll()).map((s) => [s.source, s]));
  return {
    sources: EVENT_SOURCES.map((source: EventSource) => {
      const status = statuses.get(source);
      return {
        source,
        lastSuccessAt: status?.lastSuccessAt ?? null,
        lastAttemptAt: status?.lastAttemptAt ?? null,
        ok: Boolean(status?.lastSuccessAt) && status?.consecutiveFailures === 0,
      };
    }),
  };
};

export default { list, getById, lastSync };
