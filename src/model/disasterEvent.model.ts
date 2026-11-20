import { model, Schema, type Types } from "mongoose";

const DOCUMENT_NAME = "DisasterEvent";
const COLLECTION_NAME = "DisasterEvents";

export const EVENT_SOURCES = ["usgs", "gdacs"] as const;
export const EVENT_TYPES = ["earthquake", "cyclone", "flood", "wildfire", "volcano", "drought"] as const;
// "unknown" when the source gives no level: we never make one up.
export const ALERT_LEVELS = ["green", "orange", "red", "unknown"] as const;

export type EventSource = (typeof EVENT_SOURCES)[number];
export type EventType = (typeof EVENT_TYPES)[number];
export type AlertLevel = (typeof ALERT_LEVELS)[number];
export type ZoneLevel = Exclude<AlertLevel, "unknown">;

export type ZoneGeometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };

// An area the source says is affected, e.g. a typhoon's 120 km/h wind area.
export interface Zone {
  level: ZoneLevel;
  label: string;
  geometry: ZoneGeometry;
}

// One event as an adapter hands it over, before it is stored.
export interface NormalizedEvent {
  source: EventSource;
  externalId: string;
  type: EventType;
  alertLevel: AlertLevel;
  title: string;
  description?: string;
  country?: string;
  severity?: { value: number; unit: string; text?: string };
  location: { type: "Point"; coordinates: [number, number] };
  // undefined: keep the zones already stored (not fetched this time).
  zones?: Zone[];
  startedAt: Date;
  endedAt?: Date;
  sourceUpdatedAt: Date;
  // undefined: keep the stored version, so a failed zone download is retried.
  sourceVersion?: string;
  sourceUrl?: string;
}

export type DisasterEventDoc = Omit<NormalizedEvent, "zones"> & {
  _id: Types.ObjectId;
  zones: Zone[];
  fetchedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

const zoneSchema = new Schema(
  {
    level: { type: String, enum: ["green", "orange", "red"], required: true },
    label: { type: String, default: "" },
    // Kept as given and NOT indexed: a source's polygons may break MongoDB's
    // geometry rules, and an index on them would make the write fail.
    geometry: { type: Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const disasterEventSchema = new Schema(
  {
    source: { type: String, enum: EVENT_SOURCES, required: true },
    externalId: { type: String, required: true },
    type: { type: String, enum: EVENT_TYPES, required: true },
    alertLevel: { type: String, enum: ALERT_LEVELS, required: true },
    title: { type: String, required: true },
    description: String,
    country: String,
    severity: {
      type: new Schema({ value: Number, unit: String, text: String }, { _id: false }),
      default: undefined,
    },
    location: {
      type: { type: String, enum: ["Point"], required: true },
      coordinates: { type: [Number], required: true },
    },
    zones: { type: [zoneSchema], default: [] },
    startedAt: { type: Date, required: true },
    endedAt: Date,
    sourceUpdatedAt: { type: Date, required: true },
    sourceVersion: String,
    sourceUrl: String,
    fetchedAt: { type: Date, required: true },
  },
  { timestamps: true, collection: COLLECTION_NAME },
);

disasterEventSchema.index({ source: 1, externalId: 1 }, { unique: true });
disasterEventSchema.index({ location: "2dsphere" });
disasterEventSchema.index({ startedAt: -1 });
disasterEventSchema.index({ type: 1, alertLevel: 1 });

export default model(DOCUMENT_NAME, disasterEventSchema);
