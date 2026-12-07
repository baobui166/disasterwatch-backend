import userRepo from "../repositories/user.repository.ts";
import authService from "./auth.service.ts";
import { NotFoundError } from "../core/error.response.ts";

// The same fields the auth responses carry.
const getProfile = async (userId: string) => {
  const user = await userRepo.findById(userId);
  if (!user) throw new NotFoundError("User not found");
  return authService.sanitizeUser(user);
};

export default { getProfile };
