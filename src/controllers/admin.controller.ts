import type { Request, Response } from "express";
import { CREATED, OK } from "../core/success.response.ts";
import { disconnectUser, publishRequestChanged, publishTeamChanged } from "../realtime/socket.ts";
import adminRequestService, {
  type ListQuery,
  type StatusInput,
} from "../services/adminRequest.service.ts";
import adminStatsService from "../services/adminStats.service.ts";
import adminUserService, { type BanInput, type UserListQuery } from "../services/adminUser.service.ts";
import { toAdminRequestDto } from "../services/helpRequest.dto.ts";
import type { StatsRange } from "../services/statsWindow.ts";
import teamService, { type TeamInput } from "../services/team.service.ts";

// Behind `authentication` and `requireRole("admin")`, so `req.user` is an admin.

const listRequests = async (req: Request, res: Response) => {
  const metadata = await adminRequestService.list(req.validatedQuery as ListQuery);
  new OK({ metadata }).send(res);
};

const requestDetail = async (req: Request, res: Response) => {
  const metadata = await adminRequestService.detail(String(req.params.id));
  new OK({ metadata }).send(res);
};

const changeStatus = async (req: Request, res: Response) => {
  const { doc, team } = await adminRequestService.changeStatus(
    req.user!.userId,
    String(req.params.id),
    req.body as StatusInput,
  );
  publishRequestChanged(doc, team);
  new OK({ metadata: { request: toAdminRequestDto(doc) } }).send(res);
};

const assign = async (req: Request, res: Response) => {
  const { doc, team } = await adminRequestService.assign(
    req.user!.userId,
    String(req.params.id),
    (req.body as { teamId: string | null }).teamId,
  );
  publishRequestChanged(doc, team);
  new OK({ metadata: { request: toAdminRequestDto(doc) } }).send(res);
};

const listTeams = async (_req: Request, res: Response) => {
  new OK({ metadata: { teams: await teamService.list() } }).send(res);
};

const createTeam = async (req: Request, res: Response) => {
  const team = await teamService.create(req.user!.userId, req.body as TeamInput);
  publishTeamChanged(team);
  new CREATED({ metadata: { team } }).send(res);
};

const updateTeam = async (req: Request, res: Response) => {
  const team = await teamService.update(String(req.params.id), req.body as Partial<TeamInput>);
  publishTeamChanged(team);
  new OK({ metadata: { team } }).send(res);
};

const listUsers = async (req: Request, res: Response) => {
  const metadata = await adminUserService.list(req.validatedQuery as UserListQuery);
  new OK({ metadata }).send(res);
};

// Blocking cuts the account's open tabs off at once; the refused requests
// reach their sender and the other admins like any other refusal.
const setBan = async (req: Request, res: Response) => {
  const input = req.body as BanInput;
  const userId = String(req.params.id);
  const { user, rejected } = await adminUserService.setBan(req.user!.userId, userId, input, ({ doc, team }) =>
    publishRequestChanged(doc, team),
  );
  if (input.banned) disconnectUser(userId);
  new OK({ metadata: { user, rejected: rejected.length } }).send(res);
};

const stats = async (req: Request, res: Response) => {
  const { range } = req.validatedQuery as { range: StatsRange };
  const metadata = await adminStatsService.stats(range);
  new OK({ metadata }).send(res);
};

export default {
  listRequests,
  requestDetail,
  changeStatus,
  assign,
  listTeams,
  createTeam,
  updateTeam,
  listUsers,
  setBan,
  stats,
};
