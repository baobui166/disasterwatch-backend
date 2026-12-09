import { Types } from "mongoose";
import HelpRequestModel, {
  CLOSED_STATUSES,
  type GeoPoint,
  type HelpCategory,
  type HelpRequestDoc,
  OPEN_STATUSES,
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

const create = async (payload: NewHelpRequest): Promise<HelpRequestDoc> =>
  (await HelpRequestModel.create(payload)).toObject<HelpRequestDoc>();

// The account's requests still being handled.
const countOpenByUser = (userId: UserId) =>
  HelpRequestModel.countDocuments({ userId, status: { $in: OPEN_STATUSES } }).exec();

// The sender's requests still being handled, oldest first.
// Takes back a request that should not have been stored (its account was
// blocked while it was on the way).
const deleteById = async (id: string | Types.ObjectId) => {
  await HelpRequestModel.deleteOne({ _id: id }).exec();
};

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

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  create,
  countOpenByUser,
  listOpenByUser,
  deleteById,
  listByUser,
  findByIdForUser,
  cancelOpen,
  findById,
  listOpen,
  listClosed,
  transition,
  assignOpen,
  countOpenByTeam,
  countsByUser,
  findNearbyOpen,
};
