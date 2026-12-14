import { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import HelpRequestModel from "../model/helpRequest.model.ts";
import TeamModel from "../model/team.model.ts";
import UserModel from "../model/user.model.ts";
import { connect, disconnect, skip } from "../testing/db.ts";
import adminRequestService from "./adminRequest.service.ts";
import service, { type NewRequestInput } from "./helpRequest.service.ts";

// What happens when things arrive at the same moment, on a real database.

const INPUT: NewRequestInput = {
  category: "evacuation",
  urgency: "high",
  description: "Nước lên tới mái nhà",
  contactName: "Lê Thị Hoa",
  contactPhone: "0912345678",
  location: { lat: 16.4637, lng: 107.5909 },
};
const ADMIN_ID = new Types.ObjectId().toHexString();

const newUser = async () =>
  String(
    (await UserModel.create({ email: `u${new Types.ObjectId()}@example.com`, passwordHash: "x" }))._id,
  );

describe.skipIf(Boolean(skip))("help requests sent and handled at the same moment", () => {
  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await Promise.all([HelpRequestModel.deleteMany({}), TeamModel.deleteMany({}), UserModel.deleteMany({})]);
  });

  test("six requests at once from an account with four open: only one gets in", async () => {
    const userId = await newUser();
    for (let i = 0; i < 4; i++) await service.create(userId, INPUT);

    const results = await Promise.allSettled(Array.from({ length: 6 }, () => service.create(userId, INPUT)));

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((r) => r.status === "rejected")) {
      expect(r.reason).toMatchObject({ code: "OPEN_REQUESTS_LIMIT" });
    }
    expect(await HelpRequestModel.countDocuments({ userId })).toBe(5);
  });

  test("two accounts at once do not hold each other back", async () => {
    const [a, b] = await Promise.all([newUser(), newUser()]);
    const results = await Promise.allSettled([a, b, a, b].map((id) => service.create(id, INPUT)));
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
  });

  test("a team does one request at a time, and is free again once it is done", async () => {
    const userId = await newUser();
    const [first, second] = [await service.create(userId, INPUT), await service.create(userId, INPUT)];
    const team = await TeamModel.create({
      name: "Đội xuồng Vỹ Dạ",
      leaderPhone: "0905214377",
      base: { type: "Point", coordinates: [107.6, 16.47] },
      radiusKm: 10,
      categories: ["evacuation"],
      createdBy: new Types.ObjectId(ADMIN_ID),
    });
    const verify = (id: Types.ObjectId) =>
      adminRequestService.changeStatus(ADMIN_ID, String(id), {
        from: "pending",
        to: "verified",
        teamId: String(team._id),
      });

    // Two admins send the same team to two requests at the same moment.
    const results = await Promise.allSettled([verify(first._id), verify(second._id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected");
    expect(refused?.reason).toMatchObject({ code: "TEAM_UNAVAILABLE", details: { reason: "busy" } });
    expect(await HelpRequestModel.countDocuments({ teamId: team._id })).toBe(1);

    // Done with the first: the team takes the other.
    const given = results[0].status === "fulfilled" ? first : second;
    const waiting = given === first ? second : first;
    await adminRequestService.changeStatus(ADMIN_ID, String(given._id), { from: "verified", to: "completed" });
    await expect(verify(waiting._id)).resolves.toMatchObject({ doc: { status: "verified" } });
  });
});
