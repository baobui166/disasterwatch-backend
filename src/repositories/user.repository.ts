import { type ClientSession, type PipelineStage, Types } from "mongoose";
import { normalizeVnPhone } from "../helper/phone.ts";
import HelpRequestModel, { OPEN_STATUSES } from "../model/helpRequest.model.ts";
import UserModel, { type Role, type UserDoc } from "../model/user.model.ts";

type UserId = string | Types.ObjectId;

const findByEmail = (email: string) =>
  UserModel.findOne({ email }).lean<UserDoc>().exec();

// passwordHash has `select: false` in the schema -- must opt back in
// explicitly wherever a password comparison is actually needed.
const findByEmailWithPassword = (email: string) =>
  UserModel.findOne({ email }).select("+passwordHash").lean<UserDoc>().exec();

const findById = (userId: UserId) => UserModel.findById(userId).lean<UserDoc>().exec();

const findByIdWithPassword = (userId: UserId) =>
  UserModel.findById(userId).select("+passwordHash").lean<UserDoc>().exec();

const create = (payload: Partial<UserDoc>) => UserModel.create(payload);

// `session` lets the write join a transaction (see helper/withTransaction.ts).
const updateById = (userId: UserId, update: Partial<UserDoc>, session?: ClientSession) =>
  UserModel.findByIdAndUpdate(
    userId,
    { $set: update },
    { returnDocument: "after", runValidators: true, session: session ?? undefined },
  ).lean<UserDoc>().exec();

// Called first in the transaction that stores a new help request; gives the
// account as it is now (null when it is gone). The write is the point: while
// this transaction is open, a second one doing the same for this account hits
// a write conflict and MongoDB runs it again once the first has finished, so
// each counts the account's open requests after the other has stored its own.
// A plain read would not do this: two transactions may read the same document.
const lockForNewRequest = (userId: UserId, session: ClientSession) =>
  UserModel.findByIdAndUpdate(
    userId,
    { $inc: { requestLock: 1 } },
    { returnDocument: "after", session },
  ).lean<UserDoc>().exec();

// Gives the account with this email a role; null when there is none.
const setRoleByEmail = (email: string, role: Role) =>
  UserModel.findOneAndUpdate({ email }, { $set: { role } }, { returnDocument: "after" })
    .lean<UserDoc>()
    .exec();

// Names to show for these accounts, by id: the name, or the email when the
// account has none.
const findNamesByIds = async (ids: Types.ObjectId[]): Promise<Record<string, string>> => {
  if (!ids.length) return {};
  const users = await UserModel.find({ _id: { $in: ids } }).select("name email").lean<UserDoc[]>().exec();
  return Object.fromEntries(users.map((user) => [String(user._id), user.name || user.email]));
};

// A user as the admins' list shows them: no password, and how their help
// requests went.
export interface AdminUserRow {
  _id: Types.ObjectId;
  name: string;
  email: string;
  phone: string;
  role: Role;
  isBanned: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  counts: { total: number; open: number; rejected: number };
}

// The search is plain text: what someone types never becomes a pattern.
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Part of a phone number as people type it ("+84 912", "0905 111",
// "345.678"), as the digits stored ("0912…"); null when it is not one. "84"
// alone stays digits: only a leading "+84" is the country code.
const phoneDigits = (q: string) => {
  const compact = q.replace(/[\s.-]/g, "");
  if (/^\+84\d*$/.test(compact)) return `0${compact.slice(3)}`;
  return /^\d+$/.test(compact) ? compact : null;
};

// The admins' list (admin-stats-users design): found by name, email or phone,
// those with the most refused requests first, then the newest accounts, a
// page at a time. `userId` reads one row.
const listForAdmin = async ({
  q,
  banned,
  userId,
  page,
  limit,
}: {
  q?: string;
  banned?: boolean;
  userId?: UserId;
  page: number;
  limit: number;
}): Promise<{ users: AdminUserRow[]; total: number }> => {
  const match: Record<string, unknown> = {};
  if (banned !== undefined) match.isBanned = banned;
  if (userId !== undefined) match._id = new Types.ObjectId(String(userId));
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    const digits = normalizeVnPhone(q) ?? phoneDigits(q);
    match.$or = [
      { name: pattern },
      { email: pattern },
      { phone: digits ? new RegExp(escapeRegex(digits)) : pattern },
    ];
  }
  // The order needs each account's refused count, but counting every account's
  // requests one by one (a $lookup per account) took seconds with thousands of
  // accounts. So: the refused requests are counted in one pass and joined to
  // the matching accounts, the accounts sorted, and only the page's accounts
  // get their full counts.
  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $project: {
        rejected: { $literal: 0 },
        user: { name: "$name", email: "$email", phone: "$phone", role: "$role", isBanned: "$isBanned", lastLoginAt: "$lastLoginAt", createdAt: "$createdAt" },
      },
    },
    {
      $unionWith: {
        coll: HelpRequestModel.collection.name,
        pipeline: [
          { $match: { status: "rejected", ...(match._id ? { userId: match._id } : {}) } },
          { $group: { _id: "$userId", rejected: { $sum: 1 } } },
        ],
      },
    },
    // An account's own row and its refused count become one; a count whose
    // account did not match the search has no `user` and is dropped.
    { $group: { _id: "$_id", rejected: { $sum: "$rejected" }, user: { $max: "$user" } } },
    { $match: { user: { $ne: null } } },
    { $sort: { rejected: -1, "user.createdAt": -1, _id: -1 } },
    {
      $facet: {
        users: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: HelpRequestModel.collection.name,
              localField: "_id",
              foreignField: "userId",
              pipeline: [{ $group: { _id: "$status", n: { $sum: 1 } } }],
              as: "byStatus",
            },
          },
          {
            $replaceWith: {
              $mergeObjects: [
                "$user",
                {
                  _id: "$_id",
                  counts: {
                    total: { $sum: "$byStatus.n" },
                    open: {
                      $sum: {
                        $map: {
                          input: "$byStatus",
                          in: { $cond: [{ $in: ["$$this._id", [...OPEN_STATUSES]] }, "$$this.n", 0] },
                        },
                      },
                    },
                    rejected: "$rejected",
                  },
                },
              ],
            },
          },
        ],
        total: [{ $count: "n" }],
      },
    },
  ];
  const [result] = await UserModel.aggregate<{ users: AdminUserRow[]; total: { n: number }[] }>(pipeline).exec();
  return { users: result.users, total: result.total[0]?.n ?? 0 };
};

// Every account and the blocked ones, whatever the list is filtered by.
const countAccounts = async () => {
  const [total, banned] = await Promise.all([
    UserModel.countDocuments({}).exec(),
    UserModel.countDocuments({ isBanned: true }).exec(),
  ]);
  return { total, banned };
};

// Blocks or unblocks the account; null when there is none.
const setBanned = (userId: UserId, isBanned: boolean) =>
  UserModel.findByIdAndUpdate(userId, { $set: { isBanned } }, { returnDocument: "after" })
    .lean<UserDoc>()
    .exec();

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  findByEmail,
  findByEmailWithPassword,
  findById,
  findByIdWithPassword,
  create,
  updateById,
  lockForNewRequest,
  setRoleByEmail,
  findNamesByIds,
  listForAdmin,
  countAccounts,
  setBanned,
};
