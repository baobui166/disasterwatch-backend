"use strict";

const mongoose = require("mongoose");

// Integration tests need a MongoDB replica set (transactions). Without
// TEST_MONGODB_URI they are skipped, so `npm test` still runs anywhere.
const URI = process.env.TEST_MONGODB_URI;
const skip = URI ? false : "set TEST_MONGODB_URI to a replica set to run";

// One throwaway database per test process; node --test runs files in parallel.
const connect = async () => {
  await mongoose.connect(URI, { dbName: `disasterwatch_test_${process.pid}` });
  // Build the indexes first: a transaction that meets a collection still being
  // created fails with a "catalog changes" error.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

const disconnect = async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};

module.exports = { URI, skip, connect, disconnect };
