"use strict";

const UserModel = require("../model/user.model");

const findByEmail = (email) => UserModel.findOne({ user_email: email }).lean();

// user_password has `select: false` in the schema -- must opt back in
// explicitly wherever a password comparison is actually needed.
const findByEmailWithPassword = (email) =>
  UserModel.findOne({ user_email: email }).select("+user_password").lean();

const findById = (userId) => UserModel.findById(userId).lean();

const create = (payload) => UserModel.create(payload);

// `session` lets the write join a transaction (see helper/withTransaction.js).
const updateById = (userId, update, session) =>
  UserModel.findByIdAndUpdate(
    userId,
    { $set: update },
    { returnDocument: "after", runValidators: true, session: session ?? undefined },
  ).lean();

module.exports = {
  findByEmail,
  findByEmailWithPassword,
  findById,
  create,
  updateById,
};
