"use strict";

const userRepo = require("../repositories/user.repository");
const { sanitizeUser } = require("./auth.service");
const { NotFoundError } = require("../core/error.response");

// The same fields the auth responses carry.
const getProfile = async (userId) => {
  const user = await userRepo.findById(userId);
  if (!user) throw new NotFoundError("User not found");
  return sanitizeUser(user);
};

module.exports = { getProfile };
