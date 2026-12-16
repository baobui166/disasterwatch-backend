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
import { isDuplicateKey } from "../helper/duplicateKey.ts";
import { withTransaction } from "../helper/withTransaction.ts";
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
  clientRequestId?: string;
  queuedAt?: Date;
}

const MINUTE = 60_000;
const QUEUED_AT_MIN_MS = 2 * MINUTE;
const QUEUED_AT_MAX_MS = 7 * 24 * 60 * MINUTE;

// When Send was pressed on the device, kept only when it tells the admins
// something: at least 2 minutes before the request arrived (sent offline),
// and no more than 7 days, so a device clock that is wrong is ignored.
export function acceptQueuedAt(queuedAt: Date | undefined, now: Date): Date | null {
  if (!queuedAt) return null;
  const waited = now.getTime() - queuedAt.getTime();
  return waited >= QUEUED_AT_MIN_MS && waited <= QUEUED_AT_MAX_MS ? queuedAt : null;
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
// One transaction, started by taking the account's lock: two requests sent at
// the same moment from one account take turns, so the second counts the
// first and the limit holds exactly. A block landing at the same moment takes
// turns with it too: either it comes first and the request is refused, or the
// request is stored first and the block's refusal pass finds it.
// A resend (same clientRequestId as a stored request) is answered with that
// request before the block and the limit are checked: it already holds its
// place, so it must not be refused for taking it. `created` tells the
// controller whether the admins still need to hear about it.
const create = async (
  userId: string,
  input: NewRequestInput,
): Promise<{ doc: HelpRequestDoc; created: boolean }> => {
  const { clientRequestId } = input;
  try {
    return await withTransaction(async ({ session }) => {
      const user = await userRepo.lockForNewRequest(userId, session);
      if (clientRequestId) {
        const stored = await helpRequestRepo.findByClientId(userId, clientRequestId, session);
        if (stored) return { doc: stored, created: false };
      }
      if (!user || user.isBanned) {
        throw new ForbiddenError("Your account has been blocked. Please contact support.");
      }

      const open = await helpRequestRepo.countOpenByUser(userId, session);
      if (open >= MAX_OPEN_REQUESTS_PER_USER) {
        throw new ConflictRequestError("This account already has the most open requests it may have")
          .withCode(ERROR_CODES.OPEN_REQUESTS_LIMIT)
          .withDetails({ limit: MAX_OPEN_REQUESTS_PER_USER });
      }

      const sender = new Types.ObjectId(userId);
      const doc = await helpRequestRepo.create(
        {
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
          ...(clientRequestId && { clientRequestId }),
          queuedAt: acceptQueuedAt(input.queuedAt, new Date()),
        },
        session,
      );
      if (!user.phone) await userRepo.updateById(userId, { phone: input.contactPhone }, session);
      return { doc, created: true };
    });
  } catch (error) {
    // The account's lock keeps two sends of one request in turn; the unique
    // index is the net under it. The losing write's transaction is gone, so
    // the stored request is read again outside it.
    if (clientRequestId && isDuplicateKey(error, "one_request_per_client_id")) {
      const stored = await helpRequestRepo.findByClientId(userId, clientRequestId);
      if (stored) return { doc: stored, created: false };
    }
    throw error;
  }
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
