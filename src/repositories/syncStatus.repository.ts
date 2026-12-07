import type { EventSource } from "../model/disasterEvent.model.ts";
import SyncStatusModel, { type SyncStatusDoc } from "../model/syncStatus.model.ts";

const MAX_ERROR_LENGTH = 500;

const recordSuccess = async (source: EventSource, at: Date): Promise<void> => {
  await SyncStatusModel.updateOne(
    { source },
    { $set: { lastAttemptAt: at, lastSuccessAt: at, consecutiveFailures: 0 } },
    { upsert: true },
  ).exec();
};

// Keeps one short line: the status is shown to people, the full error is in the log.
const recordFailure = async (source: EventSource, at: Date, error: string): Promise<void> => {
  const firstLine = (error.split("\n")[0] ?? "").slice(0, MAX_ERROR_LENGTH);
  await SyncStatusModel.updateOne(
    { source },
    {
      $set: { lastAttemptAt: at, lastErrorAt: at, lastError: firstLine },
      $inc: { consecutiveFailures: 1 },
    },
    { upsert: true },
  ).exec();
};

const findBySource = (source: EventSource): Promise<SyncStatusDoc | null> =>
  SyncStatusModel.findOne({ source }).lean<SyncStatusDoc>().exec();

const findAll = (): Promise<SyncStatusDoc[]> => SyncStatusModel.find().lean<SyncStatusDoc[]>().exec();

export default { recordSuccess, recordFailure, findBySource, findAll };
