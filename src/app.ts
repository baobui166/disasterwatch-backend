import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import compression from "compression";
import morgan from "morgan";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { ALLOWED_ORIGINS } from "./config/cors.config.ts";
import { readCount } from "./config/env.ts";
import { sanitizeBody } from "./middlewares/sanitize.middleware.ts";
import { apiIpErrorLimiter } from "./middlewares/rateLimiter.middleware.ts";
import { serveFrontend } from "./helper/serveFrontend.ts";
import myLogger from "./logger/myLogger.log.ts";
import routes from "./routes/index.ts";

// What the error handler below can be handed: our ErrorResponse classes, a
// plain Error with a status, or anything a library throws.
type HttpError = Error & { status?: number; code?: string; details?: unknown };

const app = express();

// Answers before logging and rate limiting, so a monitor pinging it never
// fills the log or counts against anyone.
app.get("/health", (req, res) => res.status(200).json({ status: "ok" }));

// Custom morgan token: shows "success" for 2xx/3xx responses, or the error
// message (set by the error handler below via res.locals) for 4xx/5xx.
morgan.token("result", (req, res: express.Response) => {
  if (res.statusCode >= 400) {
    return res.locals.errorMessage || "Error";
  }
  return "success";
});

// Who made the request (set by `authentication`), so the log can be counted
// per person when tuning the rate limits.
morgan.token("user", (req: express.Request) => req.user?.userId ?? "-");

app.use(morgan(":method :url :status :response-time ms - :result - user :user"));
// Helmet's defaults, with images and fetches over https allowed: the page this
// server can serve (FRONTEND_DIR below) shows basemap tiles from the map
// provider, and its service worker fetches them to keep them for offline use.
// Scripts stay limited to this server.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "https:"],
        "connect-src": ["'self'", "https:"],
      },
    },
  }),
);
app.use(compression());
// How many proxies stand in front of this server, so req.ip (which the rate
// limits count) is the visitor's address and not a proxy's: 1 is the
// frontend's nginx (docker-compose.yml), 2 is Caddy then nginx
// (docker-compose.prod.yml). Too high and a visitor could pick their own IP
// with an X-Forwarded-For header; too low and everyone shares the proxy's IP.
app.set("trust proxy", readCount("TRUST_PROXY", 1));

// CORS goes before body parsing: an error thrown while parsing (e.g. bad
// JSON) must still carry the CORS headers, or the browser hides the real
// 400 behind a generic "blocked by CORS" failure.
app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (curl/Postman) which send no Origin header.
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      // No CORS headers: the browser blocks it. Not an Error, which would be a
      // 500 and an error-level log for every scanner that sends a stray Origin.
      return callback(null, false);
    },
    credentials: true, // cho phép gửi/nhận cookies
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-client-id"],
  }),
);

app.use(express.json());
app.use(sanitizeBody);
app.use(cookieParser());

// Tier 1 for requests that have no account to count against: only failed
// requests are counted, so many people behind one IP are not affected.
app.use(apiIpErrorLimiter);

app.use("/api/v1", routes);

// The built frontend, when this one server is the whole app (Render: the
// image from the Dockerfile's last stage sets it). Unset in development and
// in docker-compose, where nginx serves the page.
if (process.env.FRONTEND_DIR) app.use(serveFrontend(process.env.FRONTEND_DIR));

// handle error
app.use((req, res, next) => {
  const error: HttpError = new Error("Route not found");
  error.status = 404;
  next(error);
});

const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  let error = err as HttpError;
  // A malformed id that slipped past validation: the client's mistake, and
  // Mongoose's own message ("Cast to ObjectId failed...") shouldn't leak.
  if (error.name === "CastError") {
    error = Object.assign(new Error("Invalid ID"), { status: 400 });
  }

  const statusCode = error.status || 500;

  // Read by the morgan ":result" token above, so the single request log
  // line already shows the error message instead of just the status code.
  res.locals.errorMessage = error.message;

  // Unexpected errors: keep the details in the logs, and in production
  // don't send internals (stack traces, driver messages) to the client.
  let message = error.message;
  if (statusCode >= 500) {
    myLogger.error(error.stack || error.message, "UnhandledError");
    if (process.env.NODE_ENV === "production") message = "Internal server error";
  }

  return res
    .status(statusCode)
    .json({
      status: statusCode,
      message,
      code: error.code,
      details: error.details,
    });
};

app.use(errorHandler);

export default app;
