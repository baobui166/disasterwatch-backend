import type { ClientSession, Types } from "mongoose";
import UserModel, { type Role, type UserDoc } from "../model/user.model.ts";

type UserId = string | Types.ObjectId;

const findByEmail = (email: string) =>
  UserModel.findOne({ email }).lean<UserDoc>().exec();

// passwordHash has `select: false` in the schema -- must opt back in
// explicitly wherever a password comparison is actually needed.
const findByEmailWithPassword = (email: string) =>
  UserModel.findOne({ email }).select("+passwordHash").lean<UserDoc>().exec();

const findById = (userId: UserId) => UserModel.findById(userId).lean<UserDoc>().exec();

const create = (payload: Partial<UserDoc>) => UserModel.create(payload);

// `session` lets the write join a transaction (see helper/withTransaction.ts).
const updateById = (userId: UserId, update: Partial<UserDoc>, session?: ClientSession) =>
  UserModel.findByIdAndUpdate(
    userId,
    { $set: update },
    { returnDocument: "after", runValidators: true, session: session ?? undefined },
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

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  findByEmail,
  findByEmailWithPassword,
  findById,
  create,
  updateById,
  setRoleByEmail,
  findNamesByIds,
};
