// Must stay the first import: modules are evaluated in import order, and the
// auth and sync configs read their env vars as soon as they load.
import "dotenv/config";
import http from "node:http";
import mongoose from "mongoose";

import "./dbs/init.mongodb.ts";
import "./model/index.ts";
import app from "./app.ts";
import { closeRealtime, initRealtime } from "./realtime/socket.ts";
import { SYNC_ENABLED } from "./config/sync.config.ts";
import { startSyncWhenConnected } from "./services/sync/scheduler.ts";

const PORT = process.env.PORT || 5500;

const server = http.createServer(app);
initRealtime(server);

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

// The disaster data sync runs here and only here, never in app.ts, so tests
// that import the app never call USGS or GDACS.
const stopSync = SYNC_ENABLED
  ? startSyncWhenConnected(mongoose.connection.asPromise())
  : Promise.resolve(undefined);

const shutdown = async () => {
  (await stopSync)?.();
  await closeRealtime();
  server.close(() => process.exit(0));
};
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());
