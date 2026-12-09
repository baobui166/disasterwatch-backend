import {
  HELP_CATEGORIES,
  type HelpCategory,
  REJECT_REASONS,
  type RejectReason,
  REQUEST_STATUSES,
  type RequestStatus,
} from "../model/helpRequest.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import { type StatsRange, statsWindow } from "./statsWindow.ts";

// A bucket's median is noise below this many verified requests, so it is left out.
const MIN_FOR_MEDIAN = 3;

const every = <K extends string>(keys: readonly K[], counts: Partial<Record<K, number>>) =>
  Object.fromEntries(keys.map((key) => [key, counts[key] ?? 0])) as Record<K, number>;

// The admin stats page (D7): what was sent in the range, with every key and
// every bucket present so the page never has to guess at a missing zero.
const stats = async (range: StatsRange, now = new Date()) => {
  const window = statsWindow(range, now);
  const [row, previousTotal] = await Promise.all([
    helpRequestRepo.statsBetween(window.from, window.to, window.bucket),
    helpRequestRepo.countCreatedBetween(window.previousFrom, window.from),
  ]);
  const byStart = new Map(row.series.map((bucket) => [bucket.start.getTime(), bucket]));
  return {
    range,
    bucket: window.bucket,
    from: window.from,
    to: window.to,
    total: row.total,
    previousTotal,
    byStatus: every<RequestStatus>(REQUEST_STATUSES, row.byStatus),
    byCategory: every<HelpCategory>(HELP_CATEGORIES, row.byCategory),
    rejectedByReason: every<RejectReason>(REJECT_REASONS, row.rejectedByReason),
    medians: row.medians,
    series: window.starts.map((start) => {
      const bucket = byStart.get(start.getTime());
      return {
        start,
        completed: bucket?.completed ?? 0,
        closedOther: bucket?.closedOther ?? 0,
        open: bucket?.open ?? 0,
        medianToVerifiedMs: bucket && bucket.verified >= MIN_FOR_MEDIAN ? bucket.medianToVerifiedMs : null,
      };
    }),
  };
};

export default { stats };
