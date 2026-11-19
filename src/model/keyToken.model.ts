import { model, Schema, type InferSchemaType, type Types } from "mongoose";

const DOCUMENT_NAME = "KeyToken";
const COLLECTION_NAME = "KeyTokens";

const keyTokenSchema = new Schema(
  {
    // The User this session belongs to (one active session per user).
    user: {
      type: Schema.Types.ObjectId,
      required: true,
      unique: true,
    },
    publicKey: { type: String, required: true },
    privateKey: { type: String, required: true },
    refreshToken: { type: String, default: "" },
    // Refresh tokens already exchanged for a new pair. If one of these is
    // ever presented again, it's a strong signal the current refresh
    // token was stolen -- the session should be treated as compromised.
    refreshTokensUsed: { type: [String], default: [] },
  },
  {
    timestamps: true,
    collection: COLLECTION_NAME,
  },
);

// A session as read with .lean(): plain fields plus _id.
export type KeyTokenDoc = InferSchemaType<typeof keyTokenSchema> & { _id: Types.ObjectId };

export default model(DOCUMENT_NAME, keyTokenSchema);
