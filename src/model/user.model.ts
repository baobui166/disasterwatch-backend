import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import LIMITS from "../core/limits.ts";

const DOCUMENT_NAME = "User";
const COLLECTION_NAME = "Users";

// Who may do what (project-spec section 2): everyone who signs up is a
// citizen; an admin is made with `npm run make-admin` (scripts/make-admin.ts).
export const ROLES = ["citizen", "volunteer", "admin"] as const;
export type Role = (typeof ROLES)[number];

// project-spec section 8.1. `lastLoginAt` is ours: set at sign-in and sign-up
// (not on token refresh), null = never signed in. `requestLock` is ours too:
// bumped by every new help request, so that two sent at once from one account
// take turns (see userRepo.lockForNewRequest). Its value means nothing.
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, maxlength: LIMITS.EMAIL },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, default: "", maxlength: LIMITS.PERSON_NAME },
    phone: { type: String, default: "", maxlength: LIMITS.PHONE },
    role: { type: String, enum: ROLES, default: "citizen" },
    isBanned: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
    requestLock: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    collection: COLLECTION_NAME,
  },
);

// A user as read with .lean(): plain fields plus _id.
export type UserDoc = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };

export default model(DOCUMENT_NAME, userSchema);
