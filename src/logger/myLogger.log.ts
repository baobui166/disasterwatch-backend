import { createLogger, format, transports } from "winston";

// One flat line per entry, to stdout so the host (Docker, ...) collects it:
// "2026-09-16 10:45:00::info::realtime::realtime socket ready".
// No file transport: container filesystems do not last.
const logger = createLogger({
  format: format.combine(
    format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    format.printf(({ timestamp, level, context, message }) => `${timestamp}::${level}::${context}::${message}`),
  ),
  transports: [new transports.Console()],
});

// `context` names where the entry comes from: a module, a job, an error class.
const myLogger = {
  log: (message: string, context: string) => logger.info({ message, context }),
  error: (message: string, context: string) => logger.error({ message, context }),
};

export default myLogger;
