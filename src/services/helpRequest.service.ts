import { Types } from "mongoose";
import { MAX_OPEN_REQUESTS_PER_USER } from "../config/helpRequest.config.ts";
import ERROR_CODES from "../core/error.codes.ts";
import { ConflictRequestError, ForbiddenError, NotFoundError } from "../core/error.response.ts";
import type {
  GeoPoint,
  HelpCategory,
  HelpRequestDoc,
  Urgency,
} from "../model/helpRequest.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import teamRepo from "../repositories/team.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import { toHelpRequestDto } from "./helpRequest.dto.ts";

const MAX_LISTED = 100;
const METERS_PER_DEGREE = 111_320;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface NewRequestInput {
  category: HelpCategory;
  urgency: Urgency;
  description: string;
  contactName: string;
  contactPhone: string;
  location: LatLng;
}

const toPoint = ({ lat, lng }: LatLng): GeoPoint => ({ type: "Point", coordinates: [lng, lat] });

// The place shown to people who may not see the real one (project-spec C9):
// 300-500 m away in a random direction. Worked out once and stored: a new
// offset on every read would let anyone average them back to the real place.
export function blurLocation({ lat, lng }: LatLng, random: () => number = Math.random): GeoPoint {
  const distance = 300 + random() * 200;
  const bearing = random() * 2 * Math.PI;
  const dLat = (distance * Math.cos(bearing)) / METERS_PER_DEGREE;
  const dLng = (distance * Math.sin(bearing)) / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  const blurredLat = Math.max(-90, Math.min(90, lat + dLat));
  const blurredLng = ((lng + dLng + 540) % 360) - 180;
  return toPoint({ lat: blurredLat, lng: blurredLng });
}

// Sends a request for help. Refused while the account already has the most
// open requests it may. An account with no phone number yet keeps the one
// given here, as the form tells the sender. Gives the stored request: the
// controller answers the sender with one view of it and tells the admins with another.
//
// ponytail: two requests sent at the very same moment can both pass the count
// and leave the account one over its limit. The per-account rate limit keeps
// that small; a counter on the user would close it if it ever matters.
const create = async (userId: string, input: NewRequestInput): Promise<HelpRequestDoc> => {
  const open = await helpRequestRepo.countOpenByUser(userId);
  if (open >= MAX_OPEN_REQUESTS_PER_USER) {
    throw new ConflictRequestError("This account already has the most open requests it may have")
      .withCode(ERROR_CODES.OPEN_REQUESTS_LIMIT)
      .withDetails({ limit: MAX_OPEN_REQUESTS_PER_USER });
  }

  const sender = new Types.ObjectId(userId);
  const doc = await helpRequestRepo.create({
    userId: sender,
    category: input.category,
    urgency: input.urgency,
    description: input.description,
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    location: toPoint(input.location),
    publicLocation: blurLocation(input.location),
    status: "pending",
    statusHistory: [{ status: "pending", by: sender, at: new Date() }],
  });

  // Read after storing: a block that landed while the request was on the way
  // is seen here, or else the block's own refusal pass finds the request.
  const user = await userRepo.findById(userId);
  if (!user || user.isBanned) {
    await helpRequestRepo.deleteById(doc._id);
    throw new ForbiddenError("Your account has been blocked. Please contact support.");
  }
  if (!user.phone) await userRepo.updateById(userId, { phone: input.contactPhone });

  return doc;
};

// The account's own requests, newest first, each with the team on its way,
// and how many may be open at once.
const listMine = async (userId: string) => {
  const docs = await helpRequestRepo.listByUser(userId, MAX_LISTED);
  const teamIds = docs.flatMap((doc) => (doc.status === "verified" && doc.teamId ? [doc.teamId] : []));
  const teams = new Map((await teamRepo.findByIds(teamIds)).map((team) => [String(team._id), team]));
  return {
    requests: docs.map((doc) => toHelpRequestDto(doc, teams.get(String(doc.teamId)) ?? null)),
    openLimit: MAX_OPEN_REQUESTS_PER_USER,
  };
};

// The sender gives up a request (project-spec C7). Only their own, and only
// while it is still being handled: a finished one stays as it ended.
const cancel = async (userId: string, id: string): Promise<HelpRequestDoc> => {
  const doc = await helpRequestRepo.cancelOpen(id, new Types.ObjectId(userId), new Date());
  if (doc) return doc;

  const existing = await helpRequestRepo.findByIdForUser(id, userId);
  if (!existing) {
    throw new NotFoundError("Help request not found").withCode(ERROR_CODES.REQUEST_NOT_FOUND);
  }
  throw new ConflictRequestError("This request is no longer open")
    .withCode(ERROR_CODES.REQUEST_NOT_OPEN)
    .withDetails({ status: existing.status });
};

export default { create, listMine, cancel };
