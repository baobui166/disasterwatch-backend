import { z } from "zod";
import { isObjectId } from "../helper/objectId.ts";
import { ALERT_LEVELS, EVENT_TYPES } from "../model/disasterEvent.model.ts";
import type { EventListFilter } from "../repositories/disasterEvent.repository.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RANGE_MS = 7 * DAY_MS;
const MAX_RANGE_MS = 31 * DAY_MS;

// "flood,cyclone" → ["flood", "cyclone"]. Empty items are dropped
// ("earthquake," is fine), and nothing left means no filter.
const csvOf = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((raw) => raw.split(",").map((item) => item.trim()).filter(Boolean))
    .pipe(z.array(z.enum(values)))
    .transform((items) => (items.length ? items : undefined));

const bbox = z
  .string()
  .transform((raw) => raw.split(",").map((item) => Number(item.trim())))
  .pipe(
    z
      .tuple([
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
      ])
      .refine(([minLng, minLat, maxLng, maxLat]) => minLng < maxLng && minLat < maxLat, {
        message: "bbox must be minLng,minLat,maxLng,maxLat with min < max",
      }),
  );

const isoDate = z.iso.datetime({ offset: true }).transform((raw) => new Date(raw));

// GET /events query → the repository's filter, with the defaults filled in:
// `to` is now, `from` 7 days before `to`. At most 31 days at a time.
export const listEventsQuery = z
  .object({
    type: csvOf(EVENT_TYPES).optional(),
    alertLevel: csvOf(ALERT_LEVELS).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    bbox: bbox.optional(),
  })
  .transform(({ type, alertLevel, from, to, bbox }): EventListFilter => {
    const end = to ?? new Date();
    return {
      types: type,
      alertLevels: alertLevel,
      from: from ?? new Date(end.getTime() - DEFAULT_RANGE_MS),
      to: end,
      bbox,
    };
  })
  .refine((f) => f.from <= f.to, { message: "from must be before to", path: ["from"] })
  .refine((f) => f.to.getTime() - f.from.getTime() <= MAX_RANGE_MS, {
    message: "from and to must be at most 31 days apart",
    path: ["from"],
  });

export const eventIdParams = z.object({
  id: z.string().refine(isObjectId, { message: "Invalid event id" }),
});
