import type { Types } from "mongoose";
import HelpRequestModel, {
  type HelpRequestDoc,
  OPEN_STATUSES,
} from "../model/helpRequest.model.ts";

type UserId = string | Types.ObjectId;
export type NewHelpRequest = Omit<HelpRequestDoc, "_id" | "assignedTo" | "createdAt" | "updatedAt">;

const create = async (payload: NewHelpRequest): Promise<HelpRequestDoc> =>
  (await HelpRequestModel.create(payload)).toObject<HelpRequestDoc>();

// The account's requests still being handled.
const countOpenByUser = (userId: UserId) =>
  HelpRequestModel.countDocuments({ userId, status: { $in: OPEN_STATUSES } }).exec();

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

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default { create, countOpenByUser, listByUser, findByIdForUser, cancelOpen };
