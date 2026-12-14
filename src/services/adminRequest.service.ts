import { Types } from "mongoose";
import { isDuplicateKey } from "../helper/duplicateKey.ts";
import ERROR_CODES from "../core/error.codes.ts";
import { BadRequestError, ConflictRequestError, NotFoundError } from "../core/error.response.ts";
import {
  type HelpCategory,
  type HelpRequestDoc,
  OPEN_STATUSES,
  type RejectReason,
  type RequestStatus,
  type StatusChange,
} from "../model/helpRequest.model.ts";
import type { TeamDoc } from "../model/team.model.ts";
import helpRequestRepo, { type RequestChanges } from "../repositories/helpRequest.repository.ts";
import teamRepo from "../repositories/team.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import { toAdminRequestDto } from "./helpRequest.dto.ts";
import teamService, { teamUnavailable } from "./team.service.ts";

// The admins' side of help requests (admin-dashboard-flow).

// Every open request comes in one answer: the app sorts and filters them
// itself. Far more than a disaster here has had open at once.
export const OPEN_LIST_LIMIT = 2000;
// Within this many meters an open request may be the same people asking twice.
const NEARBY_METERS = 300;
const NEARBY_LIMIT = 5;

// The moves an admin may make (admin-dashboard-flow section 3). A finished
// request is never opened again; cancelling is the sender's.
const ADMIN_MOVES: Partial<Record<RequestStatus, readonly RequestStatus[]>> = {
  pending: ["verified", "rejected"],
  verified: ["completed", "rejected"],
};

export interface ListQuery {
  scope: "open" | "closed";
  status?: RequestStatus;
  category?: HelpCategory;
  cursor?: string;
  limit: number;
}

export interface StatusInput {
  from: RequestStatus;
  to: RequestStatus;
  teamId?: string | null;
  reason?: RejectReason;
  duplicateOf?: string;
  note?: string;
}

// What changed, for the controller to answer with and to announce.
export interface RequestChange {
  doc: HelpRequestDoc;
  team: TeamDoc | null;
}

const isOpen = (status: RequestStatus) => (OPEN_STATUSES as readonly string[]).includes(status);

const list = async (query: ListQuery) => {
  if (query.scope === "open") {
    const docs = await helpRequestRepo.listOpen(OPEN_LIST_LIMIT + 1);
    return {
      requests: docs.slice(0, OPEN_LIST_LIMIT).map(toAdminRequestDto),
      truncated: docs.length > OPEN_LIST_LIMIT,
    };
  }
  const docs = await helpRequestRepo.listClosed({
    status: query.status,
    category: query.category,
    before: query.cursor,
    limit: query.limit + 1,
  });
  const page = docs.slice(0, query.limit);
  return {
    requests: page.map(toAdminRequestDto),
    nextCursor: docs.length > query.limit ? String(page.at(-1)!._id) : null,
  };
};

const notFound = () =>
  new NotFoundError("Help request not found").withCode(ERROR_CODES.REQUEST_NOT_FOUND);

const findOrThrow = async (id: string) => {
  const doc = await helpRequestRepo.findById(id);
  if (!doc) throw notFound();
  return doc;
};

// Everything needed to decide on one request: who sent it and how they have
// done before, other open requests close by, and the teams that could go.
const detail = async (id: string) => {
  const doc = await findOrThrow(id);
  const actorIds = [...doc.statusHistory.map((change) => change.by), ...(doc.assignedBy ? [doc.assignedBy] : [])];
  const [sender, counts, nearby, actors, teams] = await Promise.all([
    userRepo.findById(doc.userId),
    helpRequestRepo.countsByUser(doc.userId),
    isOpen(doc.status)
      ? helpRequestRepo.findNearbyOpen(doc.location, doc._id, NEARBY_METERS, NEARBY_LIMIT)
      : [],
    userRepo.findNamesByIds(actorIds),
    isOpen(doc.status) ? teamService.suggestFor(doc) : null,
  ]);

  return {
    request: toAdminRequestDto(doc),
    sender: sender && {
      id: String(sender._id),
      name: sender.name,
      email: sender.email,
      phone: sender.phone,
      role: sender.role,
      isBanned: sender.isBanned,
      counts,
    },
    // Display names of the people in the history, by id.
    actors,
    nearby: nearby.map((other) => ({
      id: String(other._id),
      category: other.category,
      urgency: other.urgency,
      status: other.status,
      contactName: other.contactName,
      createdAt: other.createdAt,
      distanceM: Math.round(other.distanceM),
    })),
    teams,
  };
};

// Why a conditional write found nothing to change: gone, or moved on.
const explainMiss = async (id: string, code: string): Promise<never> => {
  const now = await helpRequestRepo.findById(id);
  if (!now) throw notFound();
  throw new ConflictRequestError("The request has changed since it was read")
    .withCode(code)
    .withDetails({ status: now.status });
};

const teamOf = (doc: HelpRequestDoc) => (doc.teamId ? teamRepo.findById(doc.teamId) : null);

// The database refused a second open request for the team: another admin sent
// it to a different request a moment ago (see the index on help requests).
const busyIfTaken = (error: unknown): never => {
  if (isDuplicateKey(error, "one_open_request_per_team")) throw teamUnavailable("busy");
  throw error;
};

// An admin verifies (and may send a team in the same step), refuses with a
// reason, or marks a request done. `from` is the status the admin saw: if it
// has moved on, nothing changes and they are told what it is now.
const changeStatus = async (adminId: string, id: string, input: StatusInput): Promise<RequestChange> => {
  const { from, to } = input;
  if (!ADMIN_MOVES[from]?.includes(to)) {
    throw new BadRequestError("This change of status is not allowed")
      .withCode(ERROR_CODES.TRANSITION_NOT_ALLOWED)
      .withDetails({ from, to });
  }

  const current = await findOrThrow(id);
  if (current.status !== from) return explainMiss(id, ERROR_CODES.REQUEST_STATUS_CHANGED);

  const by = new Types.ObjectId(adminId);
  const at = new Date();
  const changes: RequestChanges = {};
  if (to === "verified" && input.teamId !== undefined) {
    const teamId = input.teamId;
    if (teamId && String(current.teamId) !== teamId) await teamService.ensureCanTake(teamId);
    Object.assign(changes, {
      teamId: teamId ? new Types.ObjectId(teamId) : null,
      assignedBy: teamId ? by : null,
      assignedAt: teamId ? at : null,
    });
  }
  if (to === "rejected") {
    changes.rejectReason = input.reason;
    if (input.duplicateOf) {
      if (input.duplicateOf === id || !(await helpRequestRepo.findById(input.duplicateOf))) {
        throw new BadRequestError("duplicateOf must be another existing request");
      }
      changes.duplicateOf = new Types.ObjectId(input.duplicateOf);
    }
  }

  const change: StatusChange = {
    status: to,
    by,
    at,
    ...(input.reason && { reason: input.reason }),
    ...(input.note && { note: input.note }),
  };
  const doc = await helpRequestRepo.transition(id, from, change, changes).catch(busyIfTaken);
  if (!doc) return explainMiss(id, ERROR_CODES.REQUEST_STATUS_CHANGED);
  return { doc, team: await teamOf(doc) };
};

// Sends another team to an open request, or none (teamId null).
const assign = async (adminId: string, id: string, teamId: string | null): Promise<RequestChange> => {
  const current = await findOrThrow(id);
  if (!isOpen(current.status)) return explainMiss(id, ERROR_CODES.REQUEST_NOT_OPEN);
  if (teamId && String(current.teamId) !== teamId) await teamService.ensureCanTake(teamId);

  const doc = await helpRequestRepo.assignOpen(
    id,
    teamId ? new Types.ObjectId(teamId) : null,
    new Types.ObjectId(adminId),
    new Date(),
  ).catch(busyIfTaken);
  if (!doc) return explainMiss(id, ERROR_CODES.REQUEST_NOT_OPEN);
  return { doc, team: await teamOf(doc) };
};

export default { list, detail, changeStatus, assign };
