import mongoose from "mongoose";

// Imported once, by server.ts, for its effect: opens the one shared Mongoose
// connection (Docker in development, Atlas in production) and logs its
// lifecycle. Mongoose queues queries until the connection is up.
if (process.env.NODE_ENV === "development") mongoose.set("debug", true);

mongoose.connection.on("connected", () => console.log("[MongoDB] Connection established"));
mongoose.connection.on("error", (error) => console.error("[MongoDB] Connection error:", error));
mongoose.connection.on("disconnected", () => console.warn("[MongoDB] Connection disconnected"));

mongoose
  .connect(process.env.MONGODB_URI ?? "")
  .catch((error) => console.error("[MongoDB] Initial connection error:", error));
