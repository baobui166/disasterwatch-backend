import mongoose, { type ClientSession } from "mongoose";
import myLogger from "../logger/myLogger.log.ts";

type AfterCommit = () => Promise<unknown>;

// Runs `work` as one transaction. `after` collects what must wait for the
// commit (e.g. notifications); it is sent only once the transaction has
// succeeded, and a failure to send never undoes the work. MongoDB may run
// `work` again after a write conflict, so it starts with an empty `after`
// each time.
export const withTransaction = async <T>(
  work: (ctx: { session: ClientSession; after: AfterCommit[] }) => Promise<T>,
): Promise<T> => {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    let after: AfterCommit[] = [];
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
