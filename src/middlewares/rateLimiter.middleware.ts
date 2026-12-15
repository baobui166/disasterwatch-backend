import type { Request, Response } from "express";
import { rateLimit, ipKeyGenerator, type Options } from "express-rate-limit";
import myLogger from "../logger/myLogger.log.ts";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;
const TOO_MANY_REQUESTS_MESSAGE = "Too many requests, please try again later";

// RATE_LIMIT_OBSERVE=true: log "would block" and let the request through. Used
// for the first weeks after a rollout to see real numbers before enforcing.
const observeOnly = () => process.env.RATE_LIMIT_OBSERVE === "true";

// ponytail: counters live in this process's memory (fine for one instance).
// Move to a shared store (rate-limit-redis) when the app runs more than one
// instance or on a serverless host: each instance would count on its own.
export const makeLimiter = (
  limit: number,
  windowMs = FIFTEEN_MINUTES,
  options: Partial<Options> = {},
) =>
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
      // Read by the access log (see app.ts) so a 429 shows its message.
      res.locals.errorMessage = TOO_MANY_REQUESTS_MESSAGE;
      res.status(429).json({
        status: 429,
        message: TOO_MANY_REQUESTS_MESSAGE,
      });
    },
  });

// Only ever the id that `authentication` verified, never a header the client
// sends. Without a user (a misplaced limiter) it falls back to the IP.
export const userKey = (req: Request) =>
  String(req.user?.userId ?? ipKeyGenerator(req.ip ?? ""));

// Runs after `validate`, so the email is already a trimmed lower-case string.
export const emailKey = (req: Request) => String(req.body?.email ?? "").toLowerCase();

// ---- Tier 1: the whole API ----

// One person, one counter, across every router that mounts it. Many people
// can share one IP (an office, a relief team on one network), so the person
// (not the IP) is the unit that gets limited.
export const apiUserLimiter = makeLimiter(1200, FIFTEEN_MINUTES, {
  keyGenerator: userKey,
});

// Counts only anonymous failures (401 without a token, 404 scans, 400 spam).
// A signed-in person's errors belong to their own counter, and a 429 is never
// counted, or one broken screen polling in a loop would lock a whole network out.
export const requestWasSuccessfulForIp = (req: Request, res: Response) =>
  res.statusCode < 400 || res.statusCode === 429 || Boolean(req.user);
export const apiIpErrorLimiter = makeLimiter(300, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
  requestWasSuccessful: requestWasSuccessfulForIp,
});

// The public disaster map (/events): one wide ceiling per IP, against scripts
// that fetch in a loop. Wide because a whole mobile network can share one IP
// (CGNAT), and during a disaster everyone opens the map at once. One viewer
// makes about 10-40 requests in 15 minutes (the sync status every 2 minutes,
// refreshes on new events, filters, details), so 3000 leaves room for about a
// hundred people on one IP and stops a loop of 4 requests a second in minutes.
export const publicEventsIpLimiter = makeLimiter(3000, FIFTEEN_MINUTES);

// ---- Tier 2: sensitive zones ----

// 60, not lower: a whole team signing in at once may share one IP.
export const loginIpLimiter = makeLimiter(60, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
});
// Stops guessing one account's password even from many IPs. Once an email has
// 10 wrong tries every sign-in for it is refused until the window ends.
export const loginEmailLimiter = makeLimiter(10, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
  keyGenerator: emailKey,
});
export const registerLimiter = makeLimiter(30, ONE_HOUR);
export const refreshLimiter = makeLimiter(30, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
});
// Guessing the current password from a signed-in session (a borrowed phone,
// a stolen cookie): 10 failed saves that carry a password per account, as for
// sign-in. Saves without one (the name, the phone) are not counted.
export const passwordGuessLimiter = makeLimiter(10, FIFTEEN_MINUTES, {
  skipSuccessfulRequests: true,
  skip: (req) => req.body?.newPassword === undefined && req.body?.currentPassword === undefined,
  keyGenerator: userKey,
});

// Sending help requests: 10 an hour per account, on top of the limit of open
// requests. 30 an hour per IP, wide because many people on 4G share one.
export const helpRequestUserLimiter = makeLimiter(10, ONE_HOUR, { keyGenerator: userKey });
export const helpRequestIpLimiter = makeLimiter(30, ONE_HOUR);
