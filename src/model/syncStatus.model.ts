import { model, Schema } from "mongoose";
import { EVENT_SOURCES, type EventSource } from "./disasterEvent.model.ts";

const DOCUMENT_NAME = "SyncStatus";
const COLLECTION_NAME = "SyncStatuses";

// How the last syncs of one source went: feeds the map's "updated at" banner
// and its "source unavailable" label.
export interface SyncStatusDoc {
  source: EventSource;
  lastAttemptAt: Date | null;
  lastSuccessAt: Date | null;
  lastErrorAt: Date | null;
  lastError: string | null;
  consecutiveFailures: number;
}

const syncStatusSchema = new Schema(
  {
    source: { type: String, enum: EVENT_SOURCES, required: true, unique: true },
    lastAttemptAt: { type: Date, default: null },
    lastSuccessAt: { type: Date, default: null },
    lastErrorAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    consecutiveFailures: { type: Number, default: 0 },
  },
  { timestamps: true, collection: COLLECTION_NAME },
);

export default model(DOCUMENT_NAME, syncStatusSchema);
