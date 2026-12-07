import userRepo from "../repositories/user.repository.ts";
import authService from "./auth.service.ts";
import { NotFoundError } from "../core/error.response.ts";
import type { Role } from "../model/user.model.ts";

// The same fields the auth responses carry.
const getProfile = async (userId: string) => {
  const user = await userRepo.findById(userId);
  if (!user) throw new NotFoundError("User not found");
  return authService.sanitizeUser(user);
};

// Gives the account with this email a role (scripts/make-admin.ts). The email
// is matched the way it is stored: trimmed, lower case.
const setRole = async (email: string, role: Role) => {
  const address = email.trim().toLowerCase();
  const user = await userRepo.setRoleByEmail(address, role);
  if (!user) throw new NotFoundError(`No account with the email ${address}. Sign up first.`);
  return authService.sanitizeUser(user);
};

export default { getProfile, setRole };
