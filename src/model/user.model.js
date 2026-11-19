"use strict";

const LIMITS = require("../core/limits");
const { model, Schema } = require("mongoose");

const DOCUMENT_NAME = "User";
const COLLECTION_NAME = "Users";

const userSchema = new Schema(
  {
    user_name: { type: String, default: "", maxlength: LIMITS.PERSON_NAME },
    user_password: { type: String, default: "", select: false },
    user_email: { type: String, required: true, unique: true },
    user_phone: { type: String, default: "", maxlength: LIMITS.PHONE },
    user_avatar: { type: String, default: "" },
    // Set at sign-in and sign-up (not on token refresh); null = never signed in.
    user_lastLoginAt: { type: Date, default: null },
    user_status: {
      type: String,
      default: "active",
      enum: ["active", "blocked"],
    },
  },
  {
    timestamps: true,
    collection: COLLECTION_NAME,
  },
);

module.exports = model(DOCUMENT_NAME, userSchema);
