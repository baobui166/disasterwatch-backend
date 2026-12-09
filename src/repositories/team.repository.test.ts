import { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import TeamModel from "../model/team.model.ts";
import { connect, disconnect, skip } from "../testing/db.ts";
import repo, { type NewTeam } from "./team.repository.ts";

// A team based `kmNorth` km north of the request, reaching `radiusKm`.
const team = (name: string, kmNorth: number, radiusKm: number, over: Partial<NewTeam> = {}): NewTeam => ({
  name,
  leaderPhone: "0905214377",
  base: { type: "Point", coordinates: [107.6, 16.47 + kmNorth / 111.2] },
  radiusKm,
  categories: ["evacuation"],
  capacity: 3,
  active: true,
  createdBy: new Types.ObjectId(),
  ...over,
});
const REQUEST_PLACE = { type: "Point" as const, coordinates: [107.6, 16.47] as [number, number] };

describe.skipIf(Boolean(skip))("team repository", () => {
  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await TeamModel.deleteMany({});
  });

  test("finds the active teams that take the need and reach the place, nearest first", async () => {
    await repo.create(team("Far but wide", 8, 10));
    await repo.create(team("Near", 2, 5));
    await repo.create(team("Too far for its radius", 6, 5));
    await repo.create(team("Other needs", 1, 5, { categories: ["food"] }));
    await repo.create(team("Off", 1, 5, { active: false }));

    const found = await repo.findCovering(REQUEST_PLACE, "evacuation");
    expect(found.map((t) => t.name)).toEqual(["Near", "Far but wide"]);
    expect(found[0].distanceM).toBeGreaterThan(1900);
    expect(found[0].distanceM).toBeLessThan(2100);
  });

  test("updates only the fields given and validates them", async () => {
    const created = await repo.create(team("Vỹ Dạ", 1, 5));
    const updated = await repo.updateById(String(created._id), { capacity: 4 });
    expect(updated).toMatchObject({ name: "Vỹ Dạ", capacity: 4 });
    await expect(repo.updateById(String(created._id), { capacity: 0 })).rejects.toThrow();
    expect(await repo.findByIds([created._id])).toHaveLength(1);
    expect(await repo.findByIds([])).toEqual([]);
  });
});
