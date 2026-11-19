"use strict";

const { OK, CREATED } = require("../core/success.response");
const authService = require("../services/auth.service");
const {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
} = require("../authentication/authUtils");
const {
  ACCESS_TOKEN_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
} = require("../config/auth.config");
const { setAuthCookies, clearAuthCookies } = require("../helper/authCookies");

const COOKIES = { access: ACCESS_TOKEN_COOKIE, refresh: REFRESH_TOKEN_COOKIE };

// Without "remember me" the cookies get no maxAge, so the browser drops
// them when it closes.
const setCookies = (res, tokens, remember) =>
  setAuthCookies(
    res,
    COOKIES,
    tokens,
    remember && { access: ACCESS_TOKEN_TTL_MS, refresh: REFRESH_TOKEN_TTL_MS },
  );

// Tokens only ever travel in cookies; the body carries just the user.
class AuthController {
  signup = async (req, res, next) => {
    const { user, tokens, remember } = await authService.signup(req.body);
    setCookies(res, tokens, remember);

    new CREATED({
      message: "Signed up successfully",
      metadata: { user },
    }).send(res);
  };

  signin = async (req, res, next) => {
    const { user, tokens, remember } = await authService.signin(req.body);
    setCookies(res, tokens, remember);

    new OK({
      message: "Logged in successfully",
      metadata: { user },
    }).send(res);
  };

  logout = async (req, res, next) => {
    clearAuthCookies(res, COOKIES);
    await authService.logout(req.keyStore);

    new OK({ message: "Logged out successfully" }).send(res);
  };

  refreshToken = async (req, res, next) => {
    const { user, tokens, remember } = await authService.refreshToken({
      userId: req.headers["x-client-id"],
      refreshToken: req.cookies[REFRESH_TOKEN_COOKIE],
    });
    setCookies(res, tokens, remember);

    new OK({
      message: "Token refreshed successfully",
      metadata: { user },
    }).send(res);
  };
}

module.exports = new AuthController();
