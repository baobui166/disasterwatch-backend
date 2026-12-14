// Runs Vitest. `npm test` goes through here instead of calling `vitest` directly.
//
// TEST_MONGODB_URI, when the shell does not set it, comes from .env, so the
// database tests run on every `npm test` instead of being skipped. Only that
// one key is read: the rest of .env (limits, rate limiting, the pepper) would
// make test results depend on one machine's settings.
//
// On Windows a working directory with a lower-case drive letter ("c:\...", which
// is what VS Code hands its terminals) makes Vitest load its own runner twice,
// once as "c:/" and once as "C:/", and every test file then fails with "Vitest
// failed to find the current suite" (https://github.com/vitest-dev/vitest/issues/5251).
// Upper-casing the drive letter before Vitest loads avoids it. Elsewhere this
// changes nothing.
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
process.chdir(cwd);

if (process.env.TEST_MONGODB_URI === undefined && existsSync(".env")) {
  const uri = parseEnv(readFileSync(".env", "utf8")).TEST_MONGODB_URI;
  if (uri) process.env.TEST_MONGODB_URI = uri;
}
await import(pathToFileURL(`${cwd}/node_modules/vitest/vitest.mjs`).href);
