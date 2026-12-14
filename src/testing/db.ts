import mongoose from "mongoose";

// Integration tests need a MongoDB replica set (transactions). `npm test` takes
// TEST_MONGODB_URI from the shell or from .env (scripts/vitest.mjs). Without
// it they are skipped, so `npm test` still runs anywhere.
export const URI = process.env.TEST_MONGODB_URI;
export const skip: string | false = URI ? false : "set TEST_MONGODB_URI to a replica set to run";

// One throwaway database per test process; node --test runs files in parallel.
export const connect = async () => {
  // Fail in seconds with the fix, not on Vitest's hook timeout, when the
  // database is not running.
  await mongoose
    .connect(URI as string, { dbName: `disasterwatch_test_${process.pid}`, serverSelectionTimeoutMS: 3000 })
    .catch((error: Error) => {
      throw new Error(`cannot reach TEST_MONGODB_URI: start it with \`npm run db:up\` (${error.message})`);
    });
  // Build the indexes first: a transaction that meets a collection still being
  // created fails with a "catalog changes" error.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

export const disconnect = async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};

