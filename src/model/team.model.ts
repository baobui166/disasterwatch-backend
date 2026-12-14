import { model, Schema, type Types } from "mongoose";
import LIMITS from "../core/limits.ts";
import { type GeoPoint, HELP_CATEGORIES, type HelpCategory } from "./helpRequest.model.ts";

const DOCUMENT_NAME = "Team";
const COLLECTION_NAME = "Teams";

export const TEAM_RADIUS_KM = { min: 0.5, max: 200 } as const;

// A rescue or relief team the admins send to requests (admin-dashboard-flow
// 5.6). What the team chooser needs: where it is based, how far it goes and
// which needs it takes. A team handles one request at a time (decided
// 2026-12-14): see the unique index on help requests. Teams are never deleted,
// only switched off, so the requests they handled keep pointing at them.
export interface TeamDoc {
  _id: Types.ObjectId;
  name: string;
  leaderPhone: string;
  base: GeoPoint;
  radiusKm: number;
  categories: HelpCategory[];
  active: boolean;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const teamSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: LIMITS.TEAM_NAME },
    leaderPhone: { type: String, required: true, maxlength: LIMITS.PHONE },
    base: {
      type: new Schema(
        {
          type: { type: String, enum: ["Point"], required: true },
          coordinates: { type: [Number], required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    radiusKm: { type: Number, required: true, min: TEAM_RADIUS_KM.min, max: TEAM_RADIUS_KM.max },
    categories: { type: [{ type: String, enum: HELP_CATEGORIES }], required: true },
    active: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, collection: COLLECTION_NAME },
);

teamSchema.index({ base: "2dsphere" });

export default model(DOCUMENT_NAME, teamSchema);
