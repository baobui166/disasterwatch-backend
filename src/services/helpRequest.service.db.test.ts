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
const CLIENT_ID = "6f1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";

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

  test("the same clientRequestId sent three times at once stores one request", async () => {
    const userId = await newUser();
    const input = { ...INPUT, clientRequestId: CLIENT_ID };

    const results = await Promise.allSettled([1, 2, 3].map(() => service.create(userId, input)));

    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const values = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    expect(values.filter((v) => v.created)).toHaveLength(1);
    expect(new Set(values.map((v) => String(v.doc._id))).size).toBe(1);
    expect(await HelpRequestModel.countDocuments({ userId })).toBe(1);
  });

  test("two accounts may use the same clientRequestId", async () => {
    const [a, b] = await Promise.all([newUser(), newUser()]);
    await service.create(a, { ...INPUT, clientRequestId: CLIENT_ID });
    await service.create(b, { ...INPUT, clientRequestId: CLIENT_ID });
    expect(await HelpRequestModel.countDocuments({ clientRequestId: CLIENT_ID })).toBe(2);
  });

  test("two accounts at once do not hold each other back", async () => {
    const [a, b] = await Promise.all([newUser(), newUser()]);
    const results = await Promise.allSettled([a, b, a, b].map((id) => service.create(id, INPUT)));
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
  });

  test("a team does one request at a time, and is free again once it is done", async () => {
    const userId = await newUser();
    const [first, second] = [(await service.create(userId, INPUT)).doc, (await service.create(userId, INPUT)).doc];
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
