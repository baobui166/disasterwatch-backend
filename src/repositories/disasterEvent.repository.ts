import type { AnyBulkWriteOperation } from "mongoose";
import DisasterEventModel, {
  type AlertLevel,
  type DisasterEventDoc,
  type EventSource,
  type EventType,
  type NormalizedEvent,
} from "../model/disasterEvent.model.ts";

export interface EventListFilter {
  types?: EventType[];
  alertLevels?: AlertLevel[];
  from: Date;
  to: Date;
  bbox?: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
}

export interface EventChanges {
  created: DisasterEventDoc[];
  updated: DisasterEventDoc[];
}

// Inserts new events and updates known ones, matched on (source, externalId),
// so running a sync twice never stores an event twice. Fields left undefined
// (zones, sourceVersion) keep their stored value.
// Returns what changed for the people watching: the events that are new, and
// those the source revised (a new update time, alert level or zones). Events
// fetched again unchanged are in neither list.
const upsertMany = async (events: NormalizedEvent[], fetchedAt: Date): Promise<EventChanges> => {
  if (events.length === 0) return { created: [], updated: [] };
  const key = (e: { source: string; externalId: string }) => `${e.source}:${e.externalId}`;
  const matching = {
    source: { $in: [...new Set(events.map((e) => e.source))] },
    externalId: { $in: events.map((e) => e.externalId) },
  };
  const before = new Map(
    (
      await DisasterEventModel.find(matching)
        .select({ source: 1, externalId: 1, sourceUpdatedAt: 1, alertLevel: 1 })
        .lean<Pick<DisasterEventDoc, "source" | "externalId" | "sourceUpdatedAt" | "alertLevel">[]>()
        .exec()
    ).map((doc) => [key(doc), doc]),
  );
  const isNew = (e: NormalizedEvent) => !before.has(key(e));
  const isRevised = (e: NormalizedEvent) => {
    const old = before.get(key(e));
    return (
      old !== undefined &&
      (old.sourceUpdatedAt.getTime() !== e.sourceUpdatedAt.getTime() ||
        old.alertLevel !== e.alertLevel ||
        e.zones !== undefined)
    );
  };

  const ops: AnyBulkWriteOperation[] = events.map((event) => {
    const set = Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined));
    return {
      updateOne: {
        filter: { source: event.source, externalId: event.externalId },
        update: {
          $set: { ...set, fetchedAt },
          ...(event.zones === undefined ? { $setOnInsert: { zones: [] } } : {}),
        },
        upsert: true,
      },
    };
  });
  await DisasterEventModel.bulkWrite(ops, { ordered: false });

  const created = new Set(events.filter(isNew).map(key));
  const changedKeys = new Set([...created, ...events.filter(isRevised).map(key)]);
  if (changedKeys.size === 0) return { created: [], updated: [] };
  const changed = (await DisasterEventModel.find(matching).lean<DisasterEventDoc[]>().exec()).filter(
    (doc) => changedKeys.has(key(doc)),
  );
  return {
    created: changed.filter((doc) => created.has(key(doc))),
    updated: changed.filter((doc) => !created.has(key(doc))),
  };
};

// The stored sourceVersion of each id that is already in the database.
const findVersions = async (
  source: EventSource,
  externalIds: string[],
): Promise<Map<string, string | undefined>> => {
  const docs = await DisasterEventModel.find({ source, externalId: { $in: externalIds } })
    .select({ externalId: 1, sourceVersion: 1 })
    .lean<Pick<DisasterEventDoc, "externalId" | "sourceVersion">[]>()
    .exec();
  return new Map(docs.map((doc) => [doc.externalId, doc.sourceVersion]));
};

// Events that happen during [from, to]: started before `to`, and still going
// at `from` (ended after it, or, with no end date, updated after it). So a
// flood that began three weeks ago still shows in a 24-hour filter.
const list = (filter: EventListFilter, limit: number): Promise<DisasterEventDoc[]> => {
  const query: Record<string, unknown> = {
    startedAt: { $lte: filter.to },
    $or: [
      { endedAt: { $gte: filter.from } },
      { endedAt: null, sourceUpdatedAt: { $gte: filter.from } },
    ],
  };
  if (filter.types?.length) query.type = { $in: filter.types };
  if (filter.alertLevels?.length) query.alertLevel = { $in: filter.alertLevels };
  if (filter.bbox) {
    const [minLng, minLat, maxLng, maxLat] = filter.bbox;
    // `$box` is a flat rectangle, like the map on screen. A `$geometry`
    // Polygon would be spherical: its edges bulge, and a world-sized one is
    // read as the small area outside it, so a zoomed-out map found nothing.
    query.location = { $geoWithin: { $box: [[minLng, minLat], [maxLng, maxLat]] } };
  }
  return DisasterEventModel.find(query).sort({ startedAt: -1 }).limit(limit).lean<DisasterEventDoc[]>().exec();
};

const findById = (id: string): Promise<DisasterEventDoc | null> =>
  DisasterEventModel.findById(id).lean<DisasterEventDoc>().exec();

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default { upsertMany, findVersions, list, findById };
