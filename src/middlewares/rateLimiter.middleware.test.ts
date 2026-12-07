import assert from "node:assert/strict";
import express, { type Express, type RequestHandler } from "express";
import { onTestFinished, test } from "vitest";
import {
  makeLimiter,
  userKey,
  emailKey,
  requestWasSuccessfulForIp,
} from "./rateLimiter.middleware.ts";

const serve = (app: Express) =>
  new Promise<string>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      onTestFinished(() => {
        server.closeAllConnections();
        server.close();
      });
      const address = server.address();
      resolve(`http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`);
    });
  });

const get = (base: string, path: string, headers: Record<string, string> = {}) => fetch(base + path, { headers });
const post = (base: string, path: string, body: unknown) =>
  fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

// Stands in for `authentication`: the test says who the caller is in a header.
const asUser: RequestHandler = (req, res, next) => {
  const id = req.get("x-test-user");
  if (id) req.user = { userId: id, role: "citizen" };
  next();
};

test("a blocked request gets the 429 body and a Retry-After header", async () => {
  const app = express();
  app.use(makeLimiter(1));
  app.get("/", (req, res) => res.json({ ok: true }));
  const base = await serve(app);

  assert.equal((await get(base, "/")).status, 200);
  const blocked = await get(base, "/");
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), {
    status: 429,
    message: "Too many requests, please try again later",
  });
  assert.ok(blocked.headers.get("retry-after"));
});

test("per-user limits: request N passes, N+1 is blocked, and users do not share a counter", async () => {
  const app = express();
  app.use(asUser);
  app.use(makeLimiter(2, undefined, { keyGenerator: userKey }));
  app.get("/", (req, res) => res.json({ ok: true }));
  const base = await serve(app);
  const as = (id: string) => get(base, "/", { "x-test-user": id });

  assert.equal((await as("a")).status, 200);
  assert.equal((await as("a")).status, 200);
  assert.equal((await as("a")).status, 429);
  // Same IP, different person: unaffected.
  assert.equal((await as("b")).status, 200);
});

test("one limiter mounted on two routers is one counter per person", async () => {
  const limiter = makeLimiter(2, undefined, { keyGenerator: userKey });
  const one = express.Router().use(limiter).get("/", (req, res) => res.json({}));
  const two = express.Router().use(limiter).get("/", (req, res) => res.json({}));
  const app = express();
  app.use(asUser);
  app.use("/one", one);
  app.use("/two", two);
  const base = await serve(app);
  const as = (path: string) => get(base, path, { "x-test-user": "a" });

  assert.equal((await as("/one")).status, 200);
  assert.equal((await as("/two")).status, 200);
  assert.equal((await as("/one")).status, 429);
});

test("a request with no user falls back to the IP instead of throwing", async () => {
  const app = express();
  app.use(makeLimiter(1, undefined, { keyGenerator: userKey }));
  app.get("/", (req, res) => res.json({}));
  const base = await serve(app);

  assert.equal((await get(base, "/")).status, 200);
  assert.equal((await get(base, "/")).status, 429);
});

test("failures-only limiter ignores successes and blocks after N failures", async () => {
  const app = express();
  app.use(makeLimiter(2, undefined, { skipSuccessfulRequests: true }));
  app.get("/ok", (req, res) => res.json({}));
  app.get("/bad", (req, res) => res.status(400).json({}));
  const base = await serve(app);

  for (let i = 0; i < 5; i++) assert.equal((await get(base, "/ok")).status, 200);
  assert.equal((await get(base, "/bad")).status, 400);
  assert.equal((await get(base, "/bad")).status, 400);
  assert.equal((await get(base, "/bad")).status, 429);
  assert.equal((await get(base, "/ok")).status, 429);
});

test("per-email limit: counts only wrong passwords, blocks even the right password, emails are separate and case does not matter", async () => {
  const app = express();
  app.use(express.json());
  app.use(makeLimiter(2, undefined, { skipSuccessfulRequests: true, keyGenerator: emailKey }));
  app.post("/signin", (req, res) =>
    req.body.password === "right" ? res.json({}) : res.status(401).json({}),
  );
  const base = await serve(app);
  const signin = (email: string, password: string) => post(base, "/signin", { email, password });

  for (let i = 0; i < 5; i++) assert.equal((await signin("ok@x.com", "right")).status, 200);

  assert.equal((await signin("a@x.com", "wrong")).status, 401);
  assert.equal((await signin("A@X.com", "wrong")).status, 401); // same bucket as a@x.com
  assert.equal((await signin("a@x.com", "right")).status, 429);
  assert.equal((await signin("b@x.com", "wrong")).status, 401);
});

test("observe mode lets the request through instead of blocking", async () => {
  process.env.RATE_LIMIT_OBSERVE = "true";
  onTestFinished(() => {
    delete process.env.RATE_LIMIT_OBSERVE;
  });
  const app = express();
  app.use(makeLimiter(1));
  app.get("/", (req, res) => res.json({ ok: true }));
  const base = await serve(app);

  assert.equal((await get(base, "/")).status, 200);
  assert.equal((await get(base, "/")).status, 200);
});

test("the IP error limiter counts only anonymous failures, not signed-in ones or 429s", async () => {
  const app = express();
  app.use(
    makeLimiter(2, undefined, {
      skipSuccessfulRequests: true,
      requestWasSuccessful: requestWasSuccessfulForIp,
    }),
  );
  app.use(asUser); // like `authentication`, runs after the IP limiter
  // Another limiter further down says 429 for user "a" after one request.
  app.use(makeLimiter(1, undefined, { keyGenerator: userKey }));
  app.get("/bad", (req, res) => res.status(400).json({}));
  const base = await serve(app);
  const as = (id?: string) => get(base, "/bad", id ? { "x-test-user": id } : {});

  // Signed-in failures and the 429s they cause never count against the IP.
  assert.equal((await as("a")).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await as("a")).status, 429);
  assert.equal((await as("b")).status, 400);
  // An anonymous failure does count: the IP is still under its limit of 2.
  assert.equal((await as(undefined)).status, 400);
  assert.equal((await as("c")).status, 400);
});

test("a blocked request leaves its message for the access log", async () => {
  const seen: unknown[] = [];
  const app = express();
  app.use((req, res, next) => {
    res.on("finish", () => seen.push(res.locals.errorMessage));
    next();
  });
  app.use(makeLimiter(1));
  app.get("/", (req, res) => res.json({}));
  const base = await serve(app);

  await get(base, "/");
  await get(base, "/");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen, [undefined, "Too many requests, please try again later"]);
});
