import { Types } from "mongoose";
import { expect, test } from "vitest";
import type { TeamDoc } from "../model/team.model.ts";
import type { CoveringTeam } from "../repositories/team.repository.ts";
import { rankTeams } from "./team.service.ts";

const team = (name: string, distanceM: number): CoveringTeam => ({
  _id: new Types.ObjectId(),
  name,
  leaderPhone: "0905214377",
  base: { type: "Point", coordinates: [107.6, 16.47] },
  radiusKm: 10,
  categories: ["evacuation"],
  active: true,
  createdBy: new Types.ObjectId(),
  createdAt: new Date(),
  updatedAt: new Date(),
  distanceM,
});

const counts = (...pairs: [TeamDoc, number][]) => new Map(pairs.map(([t, n]) => [String(t._id), n]));

test("suggests the nearest free team", () => {
  const near = team("Vỹ Dạ", 1_000);
  const far = team("Hương Thủy", 7_800);
  const { suggestedId, options, none } = rankTeams([far, near], new Map());
  expect(suggestedId).toBe(String(near._id));
  expect(options.map((o) => o.team.name)).toEqual(["Vỹ Dạ", "Hương Thủy"]);
  expect(none).toBeNull();
});

test("a team busy with one request is listed last and never suggested", () => {
  const busy = team("Kim Long", 500);
  const free = team("Phú Xuân", 3_400);
  const { suggestedId, options } = rankTeams([busy, free], counts([busy, 1]));
  expect(suggestedId).toBe(String(free._id));
  expect(options.at(-1)?.team).toMatchObject({ name: "Kim Long", openCount: 1 });
});

test("says why there is no suggestion", () => {
  expect(rankTeams([], new Map())).toMatchObject({ suggestedId: null, none: "none_in_range" });
  const busy = team("Kim Long", 500);
  expect(rankTeams([busy], counts([busy, 1]))).toMatchObject({ suggestedId: null, none: "all_busy" });
});

test("a request's own team is free for it, and shows its real count", () => {
  const own = team("Vỹ Dạ", 900); // its one open request is this one
  const { suggestedId, options, none } = rankTeams([own], counts([own, 1]), String(own._id));
  expect({ suggestedId, none }).toEqual({ suggestedId: String(own._id), none: null });
  expect(options[0].team.openCount).toBe(1);
});

test("distances are whole meters", () => {
  expect(rankTeams([team("A", 2_104.7)], new Map()).options[0].distanceM).toBe(2_105);
});
