import { Types } from "mongoose";
import ERROR_CODES from "../core/error.codes.ts";
import { BadRequestError, NotFoundError } from "../core/error.response.ts";
import type { RejectReason, StatusChange } from "../model/helpRequest.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import teamRepo from "../repositories/team.repository.ts";
import userRepo, { type AdminUserRow } from "../repositories/user.repository.ts";
import type { RequestChange } from "./adminRequest.service.ts";

// The coordinators' view of accounts (docs/admin-dashboard-flow.md 5.9):
// who they are, how many requests they sent, and whether they are blocked.

export const toAdminUserDto = (row: AdminUserRow) => ({
  id: String(row._id),
  name: row.name,
  email: row.email,
  phone: row.phone,
  role: row.role,
  isBanned: row.isBanned,
  lastLoginAt: row.lastLoginAt,
  createdAt: row.createdAt,
  counts: row.counts,
});

export type AdminUserDto = ReturnType<typeof toAdminUserDto>;

export interface UserListQuery {
  q?: string;
  banned?: boolean;
  page: number;
  limit: number;
}

const list = async (query: UserListQuery) => {
  const { users, total } = await userRepo.listForAdmin(query);
  return { users: users.map(toAdminUserDto), total, page: query.page };
};

export interface BanInput {
  banned: boolean;
  // Also refuse every request the account still has open, with this reason.
  rejectOpen?: { reason: RejectReason; note?: string };
}

const readBack = async (userId: string) => {
  const { users } = await userRepo.listForAdmin({ userId, page: 1, limit: 1 });
  return toAdminUserDto(users[0]);
};

// Blocks or unblocks an account. A block may also refuse its open requests,
// one at a time from the status each is in; one that moved on meanwhile
// (cancelled, or changed by another admin) is left as it now is.
const setBan = async (
  adminId: string,
  userId: string,
  input: BanInput,
): Promise<{ user: AdminUserDto; rejected: RequestChange[] }> => {
  const user = await userRepo.findById(userId);
  if (!user) throw new NotFoundError("User not found").withCode(ERROR_CODES.USER_NOT_FOUND);
  if (userId === adminId || user.role === "admin") {
    throw new BadRequestError("Admins cannot be blocked").withCode(ERROR_CODES.CANNOT_BAN_ADMIN);
  }

  await userRepo.setBanned(userId, input.banned);

  const rejected: RequestChange[] = [];
  if (input.banned && input.rejectOpen) {
    const { reason, note } = input.rejectOpen;
    const by = new Types.ObjectId(adminId);
    for (const open of await helpRequestRepo.listOpenByUser(userId)) {
      const change: StatusChange = { status: "rejected", by, at: new Date(), reason, ...(note && { note }) };
      const doc = await helpRequestRepo.transition(String(open._id), open.status, change, { rejectReason: reason });
      if (doc) rejected.push({ doc, team: doc.teamId ? await teamRepo.findById(doc.teamId) : null });
    }
  }

  return { user: await readBack(userId), rejected };
};

export default { list, setBan };
