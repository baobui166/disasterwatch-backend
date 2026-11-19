"use strict";

const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = require("express-rate-limit");
const myLogger = require("../logger/myLogger.log");

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;
const TOO_MANY_REQUESTS_MESSAGE = "Too many requests, please try again later";

// RATE_LIMIT_OBSERVE=true: log "would block" and let the request through. Used
// for the first weeks after a rollout to see real numbers before enforcing.
const observeOnly = () => process.env.RATE_LIMIT_OBSERVE === "true";

// ponytail: counters live in this process's memory (fine for one instance).
// Move to a shared store (rate-limit-redis) when the app runs more than one
// instance or on a serverless host: each instance would count on its own.
const makeLimiter = (limit, windowMs = FIFTEEN_MINUTES, options = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    ...options,
    handler: (req, res, next) => {
      if (observeOnly()) {
        myLogger.log(
          `rate limit would block ${req.method} ${req.originalUrl}`,
          "rateLimiter",
        );
        return next();
      }
      // Read by the access log (see app.js) so a 429 shows its message.
      res.locals.errorMessage = TOO_MANY_REQUESTS_MESSAGE;
      res.status(429).json({
        status: 429,
        message: TOO_MANY_REQUESTS_MESSAGE,
      });
    },
  });

// Only ever the id that `authentication` verified, never a header the client
// sends. Without a user (a misplaced limiter) it falls back to the IP.
const userKey = (req) => String(req.user?.userId ?? ipKeyGenerator(req.ip));

// Runs after `validate`, so the email is already a trimmed lower-case string.
const emailKey = (req) => String(req.body?.email ?? "").toLowerCase();

// ---- Tier 1: the whole API ----

// One person, one counter, across every router that mounts it. Many people
// can share one IP (an office, a relief team on one network), so the person
// (not the IP) is the unit that gets limited.
const apiUserLimiter = makeLimiter(1200, FIFTEEN_MINUTES, {
  keyGenerator: userKey,
});

// Counts only anonymous failures (401 without a token, 404 scans, 400 spam).
// A signed-in person's errors belong to their own counter, and a 429 is never
// counted, or one broken screen polling in a loop would lock a whole network out.
const requestWasSuccessfulForIp = (req, res) =>
  res.statusCode < 400 || res.statusCode === 429 || Boolean(req.user);
const apiIpErrorLimiter = makeLimiter(300, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
  requestWasSuccessful: requestWasSuccessfulForIp,
});

// ---- Tier 2: sensitive zones ----

// 60, not lower: a whole team signing in at once may share one IP.
const signinIpLimiter = makeLimiter(60, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
});
// Stops guessing one account's password even from many IPs. Once an email has
// 10 wrong tries every sign-in for it is refused until the window ends.
const signinEmailLimiter = makeLimiter(10, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
  keyGenerator: emailKey,
});
const signupLimiter = makeLimiter(30, ONE_HOUR);
const refreshLimiter = makeLimiter(30, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
});

module.exports = {
  makeLimiter,
  userKey,
  emailKey,
  requestWasSuccessfulForIp,
  apiUserLimiter,
  apiIpErrorLimiter,
  signinIpLimiter,
  signinEmailLimiter,
  signupLimiter,
  refreshLimiter,
};
