import { Types } from "mongoose";
import { expect, test } from "vitest";
import type { TeamDoc } from "../model/team.model.ts";
import type { CoveringTeam } from "../repositories/team.repository.ts";
import { rankTeams } from "./team.service.ts";

const team = (name: string, capacity: number, distanceM: number): CoveringTeam => ({
  _id: new Types.ObjectId(),
  name,
  leaderPhone: "0905214377",
  base: { type: "Point", coordinates: [107.6, 16.47] },
  radiusKm: 10,
  categories: ["evacuation"],
  capacity,
  active: true,
  createdBy: new Types.ObjectId(),
  createdAt: new Date(),
  updatedAt: new Date(),
  distanceM,
});

const counts = (...pairs: [TeamDoc, number][]) => new Map(pairs.map(([t, n]) => [String(t._id), n]));

test("suggests the nearest team with room, even when a farther one has less work", () => {
  const near = team("Vỹ Dạ", 3, 1_000); // 2 of 3 taken
  const far = team("Hương Thủy", 4, 7_800); // 1 of 4 taken
  const { suggestedId, options, none } = rankTeams([far, near], counts([near, 2], [far, 1]));
  expect(suggestedId).toBe(String(near._id));
  expect(options.map((o) => o.team.name)).toEqual(["Vỹ Dạ", "Hương Thủy"]);
  expect(none).toBeNull();
});

test("between teams equally far, the one with less work for its size", () => {
  const busy = team("A", 2, 2_100); // 1 of 2 taken
  const idle = team("B", 4, 2_100); // 1 of 4 taken
  expect(rankTeams([busy, idle], counts([busy, 1], [idle, 1])).suggestedId).toBe(String(idle._id));
});

test("a full team is listed last and never suggested", () => {
  const full = team("Kim Long", 3, 500);
  const free = team("Phú Xuân", 5, 3_400);
  const { suggestedId, options } = rankTeams([full, free], counts([full, 3], [free, 4]));
  expect(suggestedId).toBe(String(free._id));
  expect(options.at(-1)?.team).toMatchObject({ name: "Kim Long", openCount: 3 });
});

test("says why there is no suggestion", () => {
  expect(rankTeams([], new Map())).toMatchObject({ suggestedId: null, none: "none_in_range" });
  const full = team("Kim Long", 1, 500);
  expect(rankTeams([full], counts([full, 1]))).toMatchObject({ suggestedId: null, none: "all_full" });
});

test("a request's own team is weighed without it, and shows its real count", () => {
  const own = team("Vỹ Dạ", 1, 900); // its one open request is this one
  const { suggestedId, options, none } = rankTeams([own], counts([own, 1]), String(own._id));
  expect({ suggestedId, none }).toEqual({ suggestedId: String(own._id), none: null });
  expect(options[0].team.openCount).toBe(1);
});

test("distances are whole meters", () => {
  expect(rankTeams([team("A", 1, 2_104.7)], new Map()).options[0].distanceM).toBe(2_105);
});
