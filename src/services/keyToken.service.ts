import type { Types } from "mongoose";
import keyTokenModel, { type KeyTokenDoc } from "../model/keyToken.model.ts";
import { isObjectId } from "../helper/objectId.ts";

type UserId = string | Types.ObjectId;

// Stores/replaces a user's RSA key pair + refresh token, typically called
// right after createTokenPair() so keyStore.publicKey is what
// `authentication()` later verifies that user's access tokens against.
// Upserts so a fresh login simply overwrites any previous keys for that
// user, rather than accumulating stale rows.
const createKeyToken = async ({
  userId,
  publicKey,
  privateKey,
  refreshToken,
}: {
  userId: UserId;
  publicKey: string;
  privateKey: string;
  refreshToken: string;
}) => {
  const filter = { user: userId };
  const update = {
    publicKey,
    privateKey,
    refreshToken,
    refreshTokensUsed: [],
  };
  const options = { upsert: true, returnDocument: "after" as const };

  return keyTokenModel.findOneAndUpdate(filter, update, options).lean<KeyTokenDoc>();
};

// Used by the `authentication` middleware to fetch the key pair a given
// user's access token should have been signed with.
// A malformed id (e.g. a bad x-client-id on /auth/refresh-token) simply
// has no session, instead of throwing a Mongoose CastError.
// `fields` limits what is read: `authentication` runs on every request and only
// needs the public key, not the private key or the list of used tokens.
const findByUserID = async (userId: unknown, fields?: string) => {
  if (!isObjectId(userId)) return null;
  return keyTokenModel.findOne({ user: userId }).select(fields ?? "").lean<KeyTokenDoc>();
};

const removeKeyById = async (id: UserId) => {
  return keyTokenModel.deleteOne({ _id: id });
};

// Rotates the refresh token on an *existing* session (used by the
// refresh-token endpoint): keeps the same RSA key pair, records the old
// refresh token in refreshTokensUsed instead of wiping it, and sets the new
// one. This is what actually makes reuse detection work -- calling
// createKeyToken here instead would reset refreshTokensUsed to [] on every
// rotation, silently disabling it.
const updateRefreshToken = async ({
  userId,
  oldRefreshToken,
  newRefreshToken,
}: {
  userId: UserId;
  oldRefreshToken: string;
  newRefreshToken: string;
}) => {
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
    .lean<KeyTokenDoc>();
};

// One object, so tests can replace a function on it (an ES module's own
// exports cannot be patched).
export default {
  createKeyToken,
  findByUserID,
  removeKeyById,
  updateRefreshToken,
};
