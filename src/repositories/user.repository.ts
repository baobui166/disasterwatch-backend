import type { ClientSession, Types } from "mongoose";
import UserModel, { type UserDoc } from "../model/user.model.ts";

type UserId = string | Types.ObjectId;

const findByEmail = (email: string) =>
  UserModel.findOne({ user_email: email }).lean<UserDoc>().exec();

// user_password has `select: false` in the schema -- must opt back in
// explicitly wherever a password comparison is actually needed.
const findByEmailWithPassword = (email: string) =>
  UserModel.findOne({ user_email: email }).select("+user_password").lean<UserDoc>().exec();

const findById = (userId: UserId) => UserModel.findById(userId).lean<UserDoc>().exec();

const create = (payload: Partial<UserDoc>) => UserModel.create(payload);

// `session` lets the write join a transaction (see helper/withTransaction.ts).
const updateById = (userId: UserId, update: Partial<UserDoc>, session?: ClientSession) =>
  UserModel.findByIdAndUpdate(
    userId,
    { $set: update },
    { returnDocument: "after", runValidators: true, session: session ?? undefined },
  ).lean<UserDoc>().exec();

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  findByEmail,
  findByEmailWithPassword,
  findById,
  create,
  updateById,
};
