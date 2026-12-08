import { model, Schema, type Types } from "mongoose";
import LIMITS from "../core/limits.ts";

const DOCUMENT_NAME = "HelpRequest";
const COLLECTION_NAME = "HelpRequests";

// What the sender needs (the form's three choices, decided with the user in
// place of the six of project-spec C4).
export const HELP_CATEGORIES = ["food", "evacuation", "medical"] as const;
export const URGENCIES = ["low", "medium", "high"] as const;
// project-spec C5: pending → verified → in_progress → completed, or rejected / cancelled.
export const REQUEST_STATUSES = [
  "pending",
  "verified",
  "in_progress",
  "completed",
  "rejected",
  "cancelled",
] as const;
// Still being handled: these count against the account's limit of open requests.
export const OPEN_STATUSES = ["pending", "verified", "in_progress"] as const;

export type HelpCategory = (typeof HELP_CATEGORIES)[number];
export type Urgency = (typeof URGENCIES)[number];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface GeoPoint {
  type: "Point";
  coordinates: [number, number]; // [lng, lat]
}

// One change of status, with who made it: the audit log of project-spec 10.
export interface StatusChange {
  status: RequestStatus;
  by: Types.ObjectId;
  note?: string;
  at: Date;
}

// project-spec 8.3, plus `contactName`: a request may be sent for someone
// else, so it names the person who needs help.
export interface HelpRequestDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  category: HelpCategory;
  urgency: Urgency;
  description: string;
  contactName: string;
  contactPhone: string;
  // The real place: only the sender, admins and whoever is assigned see it.
  location: GeoPoint;
  // 300-500 m off, worked out once when the request is made (see the service).
  publicLocation: GeoPoint;
  status: RequestStatus;
  assignedTo: Types.ObjectId | null;
  statusHistory: StatusChange[];
  createdAt: Date;
  updatedAt: Date;
}

const pointSchema = new Schema(
  {
    type: { type: String, enum: ["Point"], required: true },
    coordinates: { type: [Number], required: true },
  },
  { _id: false },
);

const statusChangeSchema = new Schema(
  {
    status: { type: String, enum: REQUEST_STATUSES, required: true },
    by: { type: Schema.Types.ObjectId, ref: "User", required: true },
    note: String,
    at: { type: Date, required: true },
  },
  { _id: false },
);

const helpRequestSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    category: { type: String, enum: HELP_CATEGORIES, required: true },
    urgency: { type: String, enum: URGENCIES, required: true },
    description: { type: String, required: true, maxlength: LIMITS.DESCRIPTION },
    contactName: { type: String, required: true, maxlength: LIMITS.PERSON_NAME },
    contactPhone: { type: String, required: true, maxlength: LIMITS.PHONE },
    location: { type: pointSchema, required: true },
    publicLocation: { type: pointSchema, required: true },
    status: { type: String, enum: REQUEST_STATUSES, default: "pending" },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User", default: null },
    statusHistory: { type: [statusChangeSchema], default: [] },
  },
  { timestamps: true, collection: COLLECTION_NAME },
);

helpRequestSchema.index({ location: "2dsphere" });
helpRequestSchema.index({ status: 1, createdAt: -1 });
helpRequestSchema.index({ userId: 1, createdAt: -1 });

export default model(DOCUMENT_NAME, helpRequestSchema);
