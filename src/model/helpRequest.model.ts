import { model, Schema, type Types } from "mongoose";
import LIMITS from "../core/limits.ts";

const DOCUMENT_NAME = "HelpRequest";
const COLLECTION_NAME = "HelpRequests";

// What the sender needs (the form's three choices, decided with the user in
// place of the six of project-spec C4).
export const HELP_CATEGORIES = ["food", "evacuation", "medical"] as const;
export const URGENCIES = ["low", "medium", "high"] as const;
// project-spec C5: pending → verified → completed, or rejected / cancelled.
export const REQUEST_STATUSES = [
  "pending",
  "verified",
  "completed",
  "rejected",
  "cancelled",
] as const;
// Still being handled: these count against the account's limit of open requests.
export const OPEN_STATUSES = ["pending", "verified"] as const;
export const CLOSED_STATUSES = ["completed", "rejected", "cancelled"] as const;
// Why an admin refused a request. A fixed list, because the sender sees the
// reason (as a sentence the app translates) while the admins' notes stay internal.
export const REJECT_REASONS = [
  "duplicate",
  "unreachable",
  "incorrect",
  "out_of_area",
  "helped_elsewhere",
] as const;

export type HelpCategory = (typeof HELP_CATEGORIES)[number];
export type Urgency = (typeof URGENCIES)[number];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export type RejectReason = (typeof REJECT_REASONS)[number];

export interface GeoPoint {
  type: "Point";
  coordinates: [number, number]; // [lng, lat]
}

// One change of status, with who made it: the audit log of project-spec 10.
// `note` is for admins only; `reason` comes with a refusal.
export interface StatusChange {
  status: RequestStatus;
  by: Types.ObjectId;
  reason?: RejectReason;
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
  // The team sent to help, and which admin chose it when.
  teamId: Types.ObjectId | null;
  assignedBy: Types.ObjectId | null;
  assignedAt: Date | null;
  rejectReason: RejectReason | null;
  // The request this one repeats, when refused as a duplicate.
  duplicateOf: Types.ObjectId | null;
  statusHistory: StatusChange[];
  // The id the sender's device gave the request, kept across every try to
  // send it, so a request sent again after a dropped connection is not stored twice.
  clientRequestId?: string;
  // When the sender pressed Send, if that was well before it arrived (sent
  // while offline). null otherwise.
  queuedAt?: Date | null;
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
    reason: { type: String, enum: REJECT_REASONS },
    note: { type: String, maxlength: LIMITS.NOTE },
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
    teamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    assignedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    assignedAt: { type: Date, default: null },
    rejectReason: { type: String, enum: [...REJECT_REASONS, null], default: null },
    duplicateOf: { type: Schema.Types.ObjectId, ref: "HelpRequest", default: null },
    statusHistory: { type: [statusChangeSchema], default: [] },
    clientRequestId: { type: String },
    queuedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: COLLECTION_NAME },
);

helpRequestSchema.index({ location: "2dsphere" });
helpRequestSchema.index({ status: 1, createdAt: -1 });
helpRequestSchema.index({ userId: 1, createdAt: -1 });
// How much work each team has (the team chooser counts it on every request).
helpRequestSchema.index({ teamId: 1, status: 1 });
// A team handles one request at a time (decided 2026-12-14): a second open
// request for the same team is refused by the database itself, so two admins
// sending the same team at the same moment cannot both succeed.
helpRequestSchema.index(
  { teamId: 1 },
  {
    unique: true,
    name: "one_open_request_per_team",
    partialFilterExpression: { teamId: { $type: "objectId" }, status: { $in: [...OPEN_STATUSES] } },
  },
);
// One request per id from the sender's device: a second write with the same
// id (a resend racing the first) is refused by the database itself.
helpRequestSchema.index(
  { userId: 1, clientRequestId: 1 },
  {
    unique: true,
    name: "one_request_per_client_id",
    partialFilterExpression: { clientRequestId: { $type: "string" } },
  },
);
// The stats page picks requests by when they were sent, whatever their status.
helpRequestSchema.index({ createdAt: -1 });

export default model(DOCUMENT_NAME, helpRequestSchema);
