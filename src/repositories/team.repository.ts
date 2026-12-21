import type { Types } from "mongoose";
import type { GeoPoint } from "../model/geoPoint.ts";
import type { HelpCategory } from "../model/helpRequest.model.ts";
import TeamModel, { TEAM_RADIUS_KM, type TeamDoc } from "../model/team.model.ts";

export type NewTeam = Omit<TeamDoc, "_id" | "createdAt" | "updatedAt">;
export type TeamChanges = Partial<Omit<NewTeam, "createdBy">>;
export type CoveringTeam = TeamDoc & { distanceM: number };

const list = () => TeamModel.find().sort({ name: 1 }).lean<TeamDoc[]>().exec();

const findById = (id: string | Types.ObjectId) => TeamModel.findById(id).lean<TeamDoc>().exec();

const findByIds = (ids: Types.ObjectId[]) =>
  ids.length ? TeamModel.find({ _id: { $in: ids } }).lean<TeamDoc[]>().exec() : Promise.resolve([]);

const create = async (payload: NewTeam): Promise<TeamDoc> =>
  (await TeamModel.create(payload)).toObject<TeamDoc>();

const updateById = (id: string, changes: TeamChanges) =>
  TeamModel.findByIdAndUpdate(id, { $set: changes }, { returnDocument: "after", runValidators: true })
    .lean<TeamDoc>()
    .exec();

// The active teams that take this kind of need and whose area reaches the
// place, nearest first, each with how far its base is.
const findCovering = (place: GeoPoint, category: HelpCategory) =>
  TeamModel.aggregate<CoveringTeam>([
    {
      $geoNear: {
        near: place,
        distanceField: "distanceM",
        spherical: true,
        maxDistance: TEAM_RADIUS_KM.max * 1000,
        query: { active: true, categories: category },
      },
    },
    { $match: { $expr: { $lte: ["$distanceM", { $multiply: ["$radiusKm", 1000] }] } } },
  ]).exec();

// One object, so tests can replace a function on it.
export default { list, findById, findByIds, create, updateById, findCovering };
