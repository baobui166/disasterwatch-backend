// Makes an account an admin, or a citizen again with --revoke:
//   npm run make-admin -- someone@example.com
//   npm run make-admin -- someone@example.com --revoke
// On a server without the dev tools, after `npm run build`:
//   node dist/scripts/make-admin.js someone@example.com
// Needs MONGODB_URI, like the API. The account must exist: sign up first.
import "dotenv/config";
import mongoose from "mongoose";
import userService from "../services/user.service.ts";

const args = process.argv.slice(2);
const email = args.find((arg) => !arg.startsWith("--"));
const revoke = args.includes("--revoke");

if (!email) {
  console.error("Usage: npm run make-admin -- <email> [--revoke]");
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI ?? "");
  const user = await userService.setRole(email, revoke ? "citizen" : "admin");
  console.log(`${user.email} is now ${user.role === "admin" ? "an admin" : "a citizen"}.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
