// Moves the stored accounts to the new field names (model/migrations/users-8.1.ts).
//   npm run migrate:users
// On a server, after `npm run build`: node dist/scripts/migrate-users.js
// Needs MONGODB_URI, like the API.
import "dotenv/config";
import mongoose from "mongoose";
import { migrateUsers } from "../model/migrations/users-8.1.ts";

try {
  await mongoose.connect(process.env.MONGODB_URI ?? "");
  console.log(`${await migrateUsers()} account(s) moved to the new field names.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
