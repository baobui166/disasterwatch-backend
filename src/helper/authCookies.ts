import type { CookieOptions, Response } from "express";

// "strict" fits a frontend and a backend on the same site (app.domain.com and
// api.domain.com). If they are on different sites, the browser never sends a
// strict cookie back, so every request after sign-in fails with 401: set
// COOKIE_SAMESITE=none (cookies then must be Secure, which is forced here).
const SAME_SITES = ["strict", "lax", "none"] as const;
type SameSite = (typeof SAME_SITES)[number];
const SAME_SITE: SameSite = SAME_SITES.includes(process.env.COOKIE_SAMESITE as SameSite)
  ? (process.env.COOKIE_SAMESITE as SameSite)
  : "strict";

const baseCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" || SAME_SITE === "none",
  sameSite: SAME_SITE,
  path: "/",
};

// `names` = { access, refresh } cookie names. Without `maxAges` the cookies get
// no maxAge, so the browser drops them when it closes; the tokens' own expiry
// still applies either way.
export interface CookieNames {
  access: string;
  refresh: string;
}

export const setAuthCookies = (
  res: Response,
  names: CookieNames,
  tokens: { accessToken: string; refreshToken: string },
  maxAges?: { access: number; refresh: number } | false,
) => {
  res.cookie(names.access, tokens.accessToken, {
    ...baseCookieOptions,
    ...(maxAges && { maxAge: maxAges.access }),
  });
  res.cookie(names.refresh, tokens.refreshToken, {
    ...baseCookieOptions,
    ...(maxAges && { maxAge: maxAges.refresh }),
  });
};

export const clearAuthCookies = (res: Response, names: CookieNames) => {
  res.clearCookie(names.access, baseCookieOptions);
  res.clearCookie(names.refresh, baseCookieOptions);
};

