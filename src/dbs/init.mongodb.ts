import mongoose from "mongoose";

const connectString = process.env.MONGODB_URI ?? "";

/**
 * Singleton wrapper around the Mongoose connection to MongoDB (Docker in
 * development, Atlas in production).
 * Guarantees a single shared connection is opened and reused across the app,
 * instead of every module that needs the DB creating its own connection.
 */
class Database {
  static instance?: Database;

  constructor() {
    this.connect();
  }

  /**
   * Opens the connection to MongoDB using the URI from the
   * `MONGODB_URI` env var, and logs the main connection lifecycle events
   * (connected / error / disconnected) for visibility during development
   * and troubleshooting in production.
   */
  connect() {
    if (process.env.NODE_ENV === "development") {
      mongoose.set("debug", true);
    }

    mongoose
      .connect(connectString)
      .then(() => console.log("[MongoDB] Connected successfully"))
      .catch((error) =>
        console.error("[MongoDB] Initial connection error:", error),
      );

    mongoose.connection.on("connected", () => {
      console.log("[MongoDB] Connection established");
    });

    mongoose.connection.on("error", (error) => {
      console.error("[MongoDB] Connection error:", error);
    });

    mongoose.connection.on("disconnected", () => {
      console.warn("[MongoDB] Connection disconnected");
    });
  }

  /**
   * Returns the single shared `Database` instance, creating it (and thus
   * opening the connection) the first time it is called. Subsequent calls
   * reuse the same instance/connection.
   *
   * @returns {Database} The shared Database singleton instance.
   */
  static getInstance(): Database {
    if (!Database.instance) {
      Database.instance = new Database();
    }

    return Database.instance;
  }
}

// Creating the instance here opens the connection as soon as this module
// is imported anywhere in the app (e.g. from server.ts).
const instanceMongodb = Database.getInstance();

export default instanceMongodb;
