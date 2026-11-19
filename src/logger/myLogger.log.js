"use strict";

const { createLogger, format, transports } = require("winston");
const crypto = require("crypto");

class MyLogger {
  constructor() {
    // Renders every log line as a single flat string instead of raw JSON,
    // e.g. "2026-09-16 10:45:00::info::AuthController::<uuid>::User logged in::{"userId":1}"
    const formatPrint = format.printf(
      ({ level, message, context, requestId, timestamp, metadata }) => {
        return `${timestamp}::${level}::${context}::${requestId}::${message}::${JSON.stringify(
          metadata,
        )}`;
      },
    );

    // Console-only: logs go to stdout so a hosting platform (Docker,
    // Render, Railway, ...) can collect/aggregate them. No local file
    // transport, since container filesystems are typically ephemeral.
    this.logger = createLogger({
      format: format.combine(
        format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
        formatPrint,
      ),
      transports: [new transports.Console()],
    });
  }

  /**
   * Normalizes the flexible second argument accepted by `log()`/`error()`
   * into a single shape. Callers may pass either:
   *   - just a context string:      logger.log("msg", "AuthController")
   *   - a [context, req, metadata]  logger.log("msg", ["AuthController", req, { userId: 1 }])
   *     array, e.g. to also tag the log with the current request's id.
   *
   * @param {string|[string, import("express").Request, object]} [params]
   * @returns {{ requestId: string, context?: string, metadata?: object }}
   */
  commonParams(params) {
    let context, req, metadata;

    if (!Array.isArray(params)) {
      context = params;
    } else {
      [context, req, metadata] = params;
    }

    // Reuses the request's own id (e.g. set by a request-id middleware) so
    // every log line for the same request can be correlated; falls back to
    // a fresh id when logging outside of a request (startup, cron jobs...).
    const requestId = req?.requestId || crypto.randomUUID();
    return {
      requestId,
      context,
      metadata,
    };
  }

  log(message, params) {
    const paramsLog = this.commonParams(params);
    const logObject = Object.assign({ message }, paramsLog);
    this.logger.info(logObject);
  }

  error(message, params) {
    const paramsLog = this.commonParams(params);
    const logObject = Object.assign({ message }, paramsLog);
    this.logger.error(logObject);
  }
}

// Singleton: every file that requires this module shares the same logger
// instance/transports instead of each creating its own.
module.exports = new MyLogger();
