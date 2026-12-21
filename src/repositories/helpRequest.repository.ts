import { type ClientSession, Types } from "mongoose";
import type { GeoPoint } from "../model/geoPoint.ts";
import HelpRequestModel, {
  CLOSED_STATUSES,
  type HelpCategory,
  type HelpRequestDoc,
  OPEN_STATUSES,
  type RejectReason,
  type RequestStatus,
  type StatusChange,
} from "../model/helpRequest.model.ts";

type UserId = string | Types.ObjectId;
export type NewHelpRequest = Omit<
  HelpRequestDoc,
  | "_id"
  | "assignedTo"
  | "teamId"
  | "assignedBy"
  | "assignedAt"
  | "rejectReason"
  | "duplicateOf"
  | "createdAt"
  | "updatedAt"
>;
export type RequestChanges = Partial<
  Pick<HelpRequestDoc, "teamId" | "assignedBy" | "assignedAt" | "rejectReason" | "duplicateOf">
>;
export type NearbyRequest = HelpRequestDoc & { distanceM: number };

// `session` lets the write join a transaction (see helper/withTransaction.ts).
const create = async (payload: NewHelpRequest, session?: ClientSession): Promise<HelpRequestDoc> => {
  const [doc] = await HelpRequestModel.create([payload], { session: session ?? null });
  return doc.toObject<HelpRequestDoc>();
};

// The account's requests still being handled.
const countOpenByUser = (userId: UserId, session?: ClientSession) =>
  HelpRequestModel.countDocuments({ userId, status: { $in: OPEN_STATUSES } })
    .session(session ?? null)
    .exec();

// The sender's requests still being handled, oldest first.
const listOpenByUser = (userId: UserId) =>
  HelpRequestModel.find({ userId, status: { $in: OPEN_STATUSES } })
    .sort({ createdAt: 1, _id: 1 })
    .lean<HelpRequestDoc[]>()
    .exec();

// Newest first.
const listByUser = (userId: UserId, limit: number) =>
  HelpRequestModel.find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean<HelpRequestDoc[]>()
    .exec();

// One of the account's requests, or null when it has none with this id.
const findByIdForUser = (id: string, userId: UserId) =>
  HelpRequestModel.findOne({ _id: id, userId }).lean<HelpRequestDoc>().exec();

// The account's request with this id from the sender's device, or null.
const findByClientId = (userId: UserId, clientRequestId: string, session?: ClientSession) =>
  HelpRequestModel.findOne({ userId, clientRequestId })
    .session(session ?? null)
    .lean<HelpRequestDoc>()
    .exec();

// Cancels the account's request in one step, and only while it is still open,
// so a coordinator's change made at the same moment is never overwritten.
// Null when there was nothing open to cancel.
const cancelOpen = (id: string, userId: Types.ObjectId, at: Date) =>
  HelpRequestModel.findOneAndUpdate(
    { _id: id, userId, status: { $in: OPEN_STATUSES } },
    {
      $set: { status: "cancelled" },
      $push: { statusHistory: { status: "cancelled", by: userId, at } },
    },
    { new: true },
  )
    .lean<HelpRequestDoc>()
    .exec();

const findById = (id: string | Types.ObjectId) =>
  HelpRequestModel.findById(id).lean<HelpRequestDoc>().exec();

// Every request still being handled, newest first, at most `limit`: when
// there are more, the newest (likeliest still urgent) are the ones kept.
const listOpen = (limit: number) =>
  HelpRequestModel.find({ status: { $in: OPEN_STATUSES } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<HelpRequestDoc[]>()
    .exec();

// Finished requests, newest first, a page at a time: `before` is the last id
// of the previous page (ids grow with time).
const listClosed = ({
  status,
  category,
  before,
  limit,
}: {
  status?: RequestStatus;
  category?: HelpCategory;
  before?: string;
  limit: number;
}) =>
  HelpRequestModel.find({
    status: status ?? { $in: CLOSED_STATUSES },
    ...(category && { category }),
    ...(before && { _id: { $lt: new Types.ObjectId(before) } }),
  })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<HelpRequestDoc[]>()
    .exec();

// An admin moves a request on, in one step and only from the status they saw,
// so two admins (or the sender cancelling) can never both win. Null when the
// request is not in status `from` (or does not exist).
const transition = (
  id: string,
  from: RequestStatus,
  change: StatusChange,
  changes: RequestChanges = {},
) =>
  HelpRequestModel.findOneAndUpdate(
    { _id: id, status: from },
    { $set: { status: change.status, ...changes }, $push: { statusHistory: change } },
    { new: true },
  )
    .lean<HelpRequestDoc>()
    .exec();

// Gives an open request to a team, or takes it back (teamId null). Null when
// the request is not open.
const assignOpen = (id: string, teamId: Types.ObjectId | null, by: Types.ObjectId, at: Date) =>
  HelpRequestModel.findOneAndUpdate(
    { _id: id, status: { $in: OPEN_STATUSES } },
    { $set: { teamId, assignedBy: teamId ? by : null, assignedAt: teamId ? at : null } },
    { new: true },
  )
    .lean<HelpRequestDoc>()
    .exec();

// How many open requests each team has, by team id; teams with none are absent.
const countOpenByTeam = async (teamIds?: Types.ObjectId[]): Promise<Map<string, number>> => {
  const rows = await HelpRequestModel.aggregate<{ _id: Types.ObjectId; n: number }>([
    {
      $match: {
        status: { $in: OPEN_STATUSES },
        teamId: teamIds ? { $in: teamIds } : { $ne: null },
      },
    },
    { $group: { _id: "$teamId", n: { $sum: 1 } } },
  ]).exec();
  return new Map(rows.map((row) => [String(row._id), row.n]));
};

// What an admin weighs a sender by: how many requests, open and refused.
const countsByUser = async (userId: Types.ObjectId) => {
  const rows = await HelpRequestModel.aggregate<{ _id: RequestStatus; n: number }>([
    { $match: { userId } },
    { $group: { _id: "$status", n: { $sum: 1 } } },
  ]).exec();
  const of = (statuses: readonly RequestStatus[]) =>
    rows.filter((row) => statuses.includes(row._id)).reduce((sum, row) => sum + row.n, 0);
  return { total: of(rows.map((row) => row._id)), open: of(OPEN_STATUSES), rejected: of(["rejected"]) };
};

// Other open requests within `meters` of a place, nearest first: likely the
// same people asked twice.
const findNearbyOpen = (place: GeoPoint, exceptId: Types.ObjectId, meters: number, limit: number) =>
  HelpRequestModel.aggregate<NearbyRequest>([
    {
      $geoNear: {
        near: place,
        key: "location",
        distanceField: "distanceM",
        spherical: true,
        maxDistance: meters,
        query: { _id: { $ne: exceptId }, status: { $in: OPEN_STATUSES } },
      },
    },
    { $limit: limit },
  ]).exec();

export interface StatsBucket {
  start: Date;
  completed: number;
  closedOther: number;
  open: number;
  verified: number;
  medianToVerifiedMs: number | null;
}

export interface StatsRow {
  total: number;
  byStatus: Partial<Record<RequestStatus, number>>;
  byCategory: Partial<Record<HelpCategory, number>>;
  rejectedByReason: Partial<Record<RejectReason, number>>;
  medians: { toVerifiedMs: number | null; toCompletedMs: number | null };
  // Only the buckets something was sent in, oldest first.
  series: StatsBucket[];
}

type Counted<K> = { _id: K; n: number }[];

// When a request first reached `status`, from its history.
const firstAt = (status: RequestStatus) => ({
  $first: {
    $map: { input: { $filter: { input: "$statusHistory", cond: { $eq: ["$$this.status", status] } } }, in: "$$this.at" },
  },
});

const median = (field: string) => ({ $median: { input: field, method: "approximate" as const } });
const countIf = (cond: object) => ({ $sum: { $cond: [cond, 1, 0] } });
const tally = <K extends string>(rows: Counted<K | null>) =>
  Object.fromEntries(rows.filter((row) => row._id !== null).map((row) => [row._id, row.n])) as Partial<Record<K, number>>;

// The requests sent in [from, to), counted for the admin stats page. Days and
// hours are Vietnamese ones. A median skips requests that never reached the
// later step: refused after verifying counts towards sent → verified only.
const statsBetween = async (from: Date, to: Date, bucket: "hour" | "day"): Promise<StatsRow> => {
  const [facet] = await HelpRequestModel.aggregate<{
    byStatus: Counted<RequestStatus>;
    byCategory: Counted<HelpCategory>;
    rejectedByReason: Counted<RejectReason | null>;
    medians: { toVerifiedMs: number | null; toCompletedMs: number | null }[];
    series: (Omit<StatsBucket, "start"> & { _id: Date })[];
  }>([
    { $match: { createdAt: { $gte: from, $lt: to } } },
    { $addFields: { verifiedAt: firstAt("verified"), completedAt: firstAt("completed") } },
    {
      $addFields: {
        // $subtract gives null when either date is missing.
        toVerified: { $subtract: ["$verifiedAt", "$createdAt"] },
        toCompleted: { $subtract: ["$completedAt", "$verifiedAt"] },
        bucket: { $dateTrunc: { date: "$createdAt", unit: bucket, timezone: "Asia/Ho_Chi_Minh" } },
      },
    },
    {
      $facet: {
        byStatus: [{ $group: { _id: "$status", n: { $sum: 1 } } }],
        byCategory: [{ $group: { _id: "$category", n: { $sum: 1 } } }],
        rejectedByReason: [{ $match: { status: "rejected" } }, { $group: { _id: "$rejectReason", n: { $sum: 1 } } }],
        medians: [
          { $group: { _id: null, toVerifiedMs: median("$toVerified"), toCompletedMs: median("$toCompleted") } },
        ],
        series: [
          {
            $group: {
              _id: "$bucket",
              completed: countIf({ $eq: ["$status", "completed"] }),
              closedOther: countIf({ $in: ["$status", ["rejected", "cancelled"]] }),
              open: countIf({ $in: ["$status", OPEN_STATUSES] }),
              verified: countIf({ $ne: ["$toVerified", null] }),
              medianToVerifiedMs: median("$toVerified"),
            },
          },
          { $sort: { _id: 1 } },
        ],
      },
    },
  ]).exec();
  const byStatus = tally(facet.byStatus);
  return {
    total: facet.byStatus.reduce((sum, row) => sum + row.n, 0),
    byStatus,
    byCategory: tally(facet.byCategory),
    rejectedByReason: tally(facet.rejectedByReason),
    medians: {
      toVerifiedMs: facet.medians[0]?.toVerifiedMs ?? null,
      toCompletedMs: facet.medians[0]?.toCompletedMs ?? null,
    },
    series: facet.series.map(({ _id, ...counts }) => ({ start: _id, ...counts })),
  };
};

// How many requests were sent in [from, to): the previous period on the stats page.
const countCreatedBetween = (from: Date, to: Date) =>
  HelpRequestModel.countDocuments({ createdAt: { $gte: from, $lt: to } }).exec();

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  create,
  countOpenByUser,
  listOpenByUser,
  listByUser,
  findByIdForUser,
  findByClientId,
  cancelOpen,
  findById,
  listOpen,
  listClosed,
  transition,
  assignOpen,
  countOpenByTeam,
  countsByUser,
  findNearbyOpen,
  statsBetween,
  countCreatedBetween,
};
