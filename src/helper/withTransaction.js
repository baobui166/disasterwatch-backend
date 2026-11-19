"use strict";

const mongoose = require("mongoose");
const myLogger = require("../logger/myLogger.log");

// Runs `work` as one transaction. `after` collects what must wait for the
// commit (e.g. notifications); it is sent only once the transaction has
// succeeded, and a failure to send never undoes the work. MongoDB may run
// `work` again after a write conflict, so it starts with an empty `after`
// each time.
const withTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    let after = [];
    await session.withTransaction(async () => {
      after = [];
      result = await work({ session, after });
    });
    const sent = await Promise.allSettled(after.map((send) => send()));
    for (const r of sent) {
      if (r.status === "rejected") {
        myLogger.error(
          `post-commit task failed: ${r.reason?.message ?? r.reason}`,
          "withTransaction",
        );
      }
    }
    return result;
  } finally {
    await session.endSession();
  }
};

module.exports = { withTransaction };
