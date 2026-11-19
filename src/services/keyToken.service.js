"use strict";

const keyTokenModel = require("../model/keyToken.model");
const { isObjectId } = require("../helper/objectId");

// Stores/replaces a user's RSA key pair + refresh token, typically called
// right after createTokenPair() so keyStore.publicKey is what
// `authentication()` later verifies that user's access tokens against.
// Upserts so a fresh login simply overwrites any previous keys for that
// user, rather than accumulating stale rows.
const createKeyToken = async ({ userId, publicKey, privateKey, refreshToken }) => {
  const filter = { user: userId };
  const update = {
    publicKey,
    privateKey,
    refreshToken,
    refreshTokensUsed: [],
  };
  const options = { upsert: true, returnDocument: "after" };

  return keyTokenModel.findOneAndUpdate(filter, update, options).lean();
};

// Used by the `authentication` middleware to fetch the key pair a given
// user's access token should have been signed with.
// A malformed id (e.g. a bad x-client-id on /auth/refresh-token) simply
// has no session, instead of throwing a Mongoose CastError.
// `fields` limits what is read: `authentication` runs on every request and only
// needs the public key, not the private key or the list of used tokens.
const findByUserID = async (userId, fields) => {
  if (!isObjectId(userId)) return null;
  return keyTokenModel.findOne({ user: userId }).select(fields).lean();
};

const removeKeyById = async (id) => {
  return keyTokenModel.deleteOne({ _id: id });
};

// Rotates the refresh token on an *existing* session (used by the
// refresh-token endpoint): keeps the same RSA key pair, records the old
// refresh token in refreshTokensUsed instead of wiping it, and sets the new
// one. This is what actually makes reuse detection work -- calling
// createKeyToken here instead would reset refreshTokensUsed to [] on every
// rotation, silently disabling it.
const updateRefreshToken = async ({ userId, oldRefreshToken, newRefreshToken }) => {
  return keyTokenModel
    .findOneAndUpdate(
      { user: userId },
      {
        $set: { refreshToken: newRefreshToken },
        // shortcut: only the last 5 used tokens are remembered, so replaying an older
        // one is refused (401) but no longer kills the session; raise it if that matters.
        $push: { refreshTokensUsed: { $each: [oldRefreshToken], $slice: -5 } },
      },
      { returnDocument: "after" },
    )
    .lean();
};

module.exports = {
  createKeyToken,
  findByUserID,
  removeKeyById,
  updateRefreshToken,
};
