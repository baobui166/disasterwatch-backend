import userRepo, {
  type AdminUserRow,
} from "../repositories/user.repository.ts";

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

export default { list };
