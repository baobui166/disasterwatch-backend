const express = require("express");
const cors = require("cors");
const compression = require("compression");
const morgan = require("morgan");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const { sanitizeBody } = require("./middlewares/sanitize.middleware");
const { apiIpErrorLimiter } = require("./middlewares/rateLimiter.middleware");
const myLogger = require("./logger/myLogger.log");

const app = express();

// Answers before logging and rate limiting, so a monitor pinging it never
// fills the log or counts against anyone.
app.get("/health", (req, res) => res.status(200).json({ status: "ok" }));

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Custom morgan token: shows "success" for 2xx/3xx responses, or the error
// message (set by the error handler below via res.locals) for 4xx/5xx.
morgan.token("result", (req, res) => {
  if (res.statusCode >= 400) {
    return res.locals.errorMessage || "Error";
  }
  return "success";
});

// Who made the request (set by `authentication`), so the log can be counted
// per person when tuning the rate limits.
morgan.token("user", (req) => req.user?.userId ?? "-");

app.use(morgan(":method :url :status :response-time ms - :result - user :user"));
app.use(helmet());
app.use(compression());
app.set("trust proxy", 1);

// CORS goes before body parsing: an error thrown while parsing (e.g. bad
// JSON) must still carry the CORS headers, or the browser hides the real
// 400 behind a generic "blocked by CORS" failure.
app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (curl/Postman) which send no Origin header.
      if (!origin || allowedOrigins.includes(origin)) {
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

app.use("/api/v1", require("./routes"));

// handle error
app.use((req, res, next) => {
  const error = new Error("Route not found");
  error.status = 404;
  next(error);
});

app.use((error, req, res, next) => {
  // A malformed id that slipped past validation: the client's mistake, and
  // Mongoose's own message ("Cast to ObjectId failed...") shouldn't leak.
  if (error.name === "CastError") {
    error = { status: 400, message: "Invalid ID" };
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
});

module.exports = app;
