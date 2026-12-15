import type { Request, Response } from "express";
import { OK, CREATED } from "../core/success.response.ts";
import authService from "../services/auth.service.ts";
import userService from "../services/user.service.ts";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
} from "../authentication/authUtils.ts";
import {
  ACCESS_TOKEN_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
} from "../config/auth.config.ts";
import { setAuthCookies, clearAuthCookies } from "../helper/authCookies.ts";

const COOKIES = { access: ACCESS_TOKEN_COOKIE, refresh: REFRESH_TOKEN_COOKIE };

// Without "remember me" the cookies get no maxAge, so the browser drops
// them when it closes.
const setCookies = (
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
  remember: boolean,
) =>
  setAuthCookies(
    res,
    COOKIES,
    tokens,
    remember && { access: ACCESS_TOKEN_TTL_MS, refresh: REFRESH_TOKEN_TTL_MS },
  );

// Tokens only ever travel in cookies; the body carries just the user.
// Routes behind `authentication` can rely on req.user and req.keyStore.
class AuthController {
  register = async (req: Request, res: Response) => {
    const { user, tokens, remember } = await authService.register(req.body);
    setCookies(res, tokens, remember);

    new CREATED({
      message: "Signed up successfully",
      metadata: { user },
    }).send(res);
  };

  login = async (req: Request, res: Response) => {
    const { user, tokens, remember } = await authService.login(req.body);
    setCookies(res, tokens, remember);

    new OK({
      message: "Logged in successfully",
      metadata: { user },
    }).send(res);
  };

  logout = async (req: Request, res: Response) => {
    clearAuthCookies(res, COOKIES);
    await authService.logout(req.keyStore!);

    new OK({ message: "Logged out successfully" }).send(res);
  };

  refreshToken = async (req: Request, res: Response) => {
    const { user, tokens, remember } = await authService.refreshToken({
      userId: req.get("x-client-id"),
      refreshToken: req.cookies[REFRESH_TOKEN_COOKIE],
    });
    setCookies(res, tokens, remember);

    new OK({
      message: "Token refreshed successfully",
      metadata: { user },
    }).send(res);
  };

  me = async (req: Request, res: Response) => {
    const user = await userService.getProfile(req.user!.userId);
    new OK({ message: "OK", metadata: { user } }).send(res);
  };

  // After a password change the new session's cookies replace this device's,
  // so it stays signed in while every other device is signed out.
  updateMe = async (req: Request, res: Response) => {
    const { user, tokens, remember } = await authService.updateMe(req.user!.userId, req.body, {
      remember: req.user!.remember !== false,
    });
    if (tokens) setCookies(res, tokens, remember);
    new OK({ message: "Profile updated", metadata: { user } }).send(res);
  };
}

export default new AuthController();
