import mongoose from "mongoose";

// Integration tests need a MongoDB replica set (transactions). Without
// TEST_MONGODB_URI they are skipped, so `npm test` still runs anywhere.
export const URI = process.env.TEST_MONGODB_URI;
export const skip: string | false = URI ? false : "set TEST_MONGODB_URI to a replica set to run";

// One throwaway database per test process; node --test runs files in parallel.
export const connect = async () => {
  await mongoose.connect(URI as string, { dbName: `disasterwatch_test_${process.pid}` });
  // Build the indexes first: a transaction that meets a collection still being
  // created fails with a "catalog changes" error.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

export const disconnect = async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};

