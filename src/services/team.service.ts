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
  capacity: number;
  active: boolean;
}

export interface TeamOption {
  team: TeamDto;
  distanceM: number;
}

// Why no team was suggested: none reaches the place with this kind of need,
// or every one that does is already at its limit.
export type NoTeamReason = "none_in_range" | "all_full";

// The team chooser (admin-dashboard-flow 5.6): of the teams that cover the
// place, the nearest one with room, the least work for its size breaking a
// tie. Every covering team is listed, best first, full ones last.
//
// `ownTeamId` is the team the request already has: the request is among its
// open ones, but keeping it there takes no new place (changeStatus and
// assign skip the check for it too), so it is weighed without it. Its
// openCount still shows the real number.
export function rankTeams(
  covering: CoveringTeam[],
  openCounts: Map<string, number>,
  ownTeamId: string | null = null,
) {
  const taken = ({ team }: TeamOption) => team.openCount - (team.id === ownTeamId ? 1 : 0);
  const isFull = (option: TeamOption) => taken(option) >= option.team.capacity;
  const load = (option: TeamOption) => taken(option) / option.team.capacity;
  const options: TeamOption[] = covering
    .map((team) => ({
      team: toTeamDto(team, openCounts.get(String(team._id)) ?? 0),
      distanceM: Math.round(team.distanceM),
    }))
    .sort(
      (a, b) =>
        Number(isFull(a)) - Number(isFull(b)) || a.distanceM - b.distanceM || load(a) - load(b),
    );
  const best = options.find((option) => !isFull(option));
  const none: NoTeamReason | null = best ? null : options.length ? "all_full" : "none_in_range";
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

// The team, when it may take one more request: it exists, is active and has
// room. Checked just before the request is given to it.
//
// ponytail: two admins giving the last free place of a team at the very same
// moment can leave it one over. Its limit is a guide for the admins, not a
// hard rule, so the check is not made atomic.
const ensureCanTake = async (teamId: string): Promise<TeamDoc> => {
  const team = await teamRepo.findById(teamId);
  if (!team) throw new NotFoundError("Team not found").withCode(ERROR_CODES.TEAM_NOT_FOUND);
  const unavailable = (reason: "inactive" | "full") =>
    new ConflictRequestError("This team cannot take the request")
      .withCode(ERROR_CODES.TEAM_UNAVAILABLE)
      .withDetails({ reason });
  if (!team.active) throw unavailable("inactive");
  const open = (await helpRequestRepo.countOpenByTeam([team._id])).get(String(team._id)) ?? 0;
  if (open >= team.capacity) throw unavailable("full");
  return team;
};

export default { suggestFor, list, create, update, ensureCanTake };
