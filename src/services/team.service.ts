import { Types } from "mongoose";
import ERROR_CODES from "../core/error.codes.ts";
import { ConflictRequestError, NotFoundError } from "../core/error.response.ts";
import type { HelpCategory, HelpRequestDoc } from "../model/helpRequest.model.ts";
import type { TeamDoc } from "../model/team.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import teamRepo, { type CoveringTeam, type TeamChanges } from "../repositories/team.repository.ts";
import { type TeamDto, toTeamDto } from "./helpRequest.dto.ts";
import type { LatLng } from "./helpRequest.service.ts";

export interface TeamInput {
  name: string;
  leaderPhone: string;
  base: LatLng;
  radiusKm: number;
  categories: HelpCategory[];
  active: boolean;
}

export interface TeamOption {
  team: TeamDto;
  distanceM: number;
}

// Why no team was suggested: none reaches the place with this kind of need,
// or every one that does is busy with another request.
export type NoTeamReason = "none_in_range" | "all_busy";

// The team chooser (admin-dashboard-flow 5.6): of the teams that cover the
// place, the nearest free one. A team handles one request at a time, and is
// free again once that request is closed. Every covering team is listed, best
// first, busy ones last.
//
// `ownTeamId` is the team the request already has: that team is busy with
// this very request, so it counts as free for it (changeStatus and assign
// skip the check for it too). Its openCount still shows the real number.
export function rankTeams(
  covering: CoveringTeam[],
  openCounts: Map<string, number>,
  ownTeamId: string | null = null,
) {
  const isBusy = ({ team }: TeamOption) => team.openCount - (team.id === ownTeamId ? 1 : 0) > 0;
  const options: TeamOption[] = covering
    .map((team) => ({
      team: toTeamDto(team, openCounts.get(String(team._id)) ?? 0),
      distanceM: Math.round(team.distanceM),
    }))
    .sort((a, b) => Number(isBusy(a)) - Number(isBusy(b)) || a.distanceM - b.distanceM);
  const best = options.find((option) => !isBusy(option));
  const none: NoTeamReason | null = best ? null : options.length ? "all_busy" : "none_in_range";
  return { suggestedId: best?.team.id ?? null, options, none };
}

// For an open request.
const suggestFor = async (request: HelpRequestDoc) => {
  const covering = await teamRepo.findCovering(request.location, request.category);
  const openCounts = await helpRequestRepo.countOpenByTeam(covering.map((team) => team._id));
  return rankTeams(covering, openCounts, request.teamId ? String(request.teamId) : null);
};

const list = async () => {
  const [teams, openCounts] = await Promise.all([teamRepo.list(), helpRequestRepo.countOpenByTeam()]);
  return teams.map((team) => toTeamDto(team, openCounts.get(String(team._id)) ?? 0));
};

const toPoint = ({ lat, lng }: LatLng) => ({ type: "Point" as const, coordinates: [lng, lat] as [number, number] });

const create = async (adminId: string, input: TeamInput) =>
  toTeamDto(
    await teamRepo.create({
      ...input,
      base: toPoint(input.base),
      createdBy: new Types.ObjectId(adminId),
    }),
  );

const update = async (id: string, input: Partial<TeamInput>) => {
  const { base, ...rest } = input;
  const changes: TeamChanges = { ...rest, ...(base && { base: toPoint(base) }) };
  const team = await teamRepo.updateById(id, changes);
  if (!team) throw new NotFoundError("Team not found").withCode(ERROR_CODES.TEAM_NOT_FOUND);
  const openCounts = await helpRequestRepo.countOpenByTeam([team._id]);
  return toTeamDto(team, openCounts.get(String(team._id)) ?? 0);
};

export const teamUnavailable = (reason: "inactive" | "busy") =>
  new ConflictRequestError("This team cannot take the request")
    .withCode(ERROR_CODES.TEAM_UNAVAILABLE)
    .withDetails({ reason });

// The team, when it may take the request: it exists, is active and is not
// busy with another one. Checked just before the request is given to it, to
// answer early with the reason. Two admins sending the same free team at the
// same moment both pass here; the unique index on help requests then lets
// only one of them through (see `busyIfTaken` in adminRequest.service.ts).
const ensureCanTake = async (teamId: string): Promise<TeamDoc> => {
  const team = await teamRepo.findById(teamId);
  if (!team) throw new NotFoundError("Team not found").withCode(ERROR_CODES.TEAM_NOT_FOUND);
  if (!team.active) throw teamUnavailable("inactive");
  const open = (await helpRequestRepo.countOpenByTeam([team._id])).get(String(team._id)) ?? 0;
  if (open > 0) throw teamUnavailable("busy");
  return team;
};

export default { suggestFor, list, create, update, ensureCanTake };
