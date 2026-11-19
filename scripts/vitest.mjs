// Runs Vitest. `npm test` goes through here instead of calling `vitest` directly.
//
// On Windows a working directory with a lower-case drive letter ("c:\...", which
// is what VS Code hands its terminals) makes Vitest load its own runner twice,
// once as "c:/" and once as "C:/", and every test file then fails with "Vitest
// failed to find the current suite" (https://github.com/vitest-dev/vitest/issues/5251).
// Upper-casing the drive letter before Vitest loads avoids it. Elsewhere this
// changes nothing.
import { pathToFileURL } from "node:url";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
process.chdir(cwd);
await import(pathToFileURL(`${cwd}/node_modules/vitest/vitest.mjs`).href);
