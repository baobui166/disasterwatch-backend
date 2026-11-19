"use strict";

// "strict" fits a frontend and a backend on the same site (app.domain.com and
// api.domain.com). If they are on different sites, the browser never sends a
// strict cookie back, so every request after sign-in fails with 401: set
// COOKIE_SAMESITE=none (cookies then must be Secure, which is forced here).
const SAME_SITE = ["strict", "lax", "none"].includes(process.env.COOKIE_SAMESITE)
  ? process.env.COOKIE_SAMESITE
  : "strict";

const baseCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" || SAME_SITE === "none",
  sameSite: SAME_SITE,
  path: "/",
};

// `names` = { access, refresh } cookie names. Without `maxAges` the cookies get
// no maxAge, so the browser drops them when it closes; the tokens' own expiry
// still applies either way.
const setAuthCookies = (res, names, tokens, maxAges) => {
  res.cookie(names.access, tokens.accessToken, {
    ...baseCookieOptions,
    ...(maxAges && { maxAge: maxAges.access }),
  });
  res.cookie(names.refresh, tokens.refreshToken, {
    ...baseCookieOptions,
    ...(maxAges && { maxAge: maxAges.refresh }),
  });
};

const clearAuthCookies = (res, names) => {
  res.clearCookie(names.access, baseCookieOptions);
  res.clearCookie(names.refresh, baseCookieOptions);
};

module.exports = { setAuthCookies, clearAuthCookies };
