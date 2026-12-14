import { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import HelpRequestModel, { type HelpRequestDoc, type RequestStatus } from "../model/helpRequest.model.ts";
import { connect, disconnect, skip } from "../testing/db.ts";
import repo, { type NewHelpRequest } from "./helpRequest.repository.ts";

const owner = new Types.ObjectId();
const other = new Types.ObjectId();

// About 111 m per 0.001 degree of latitude.
const place = (lat = 16.4637, lng = 107.5909) => ({ type: "Point" as const, coordinates: [lng, lat] as [number, number] });

const request = (userId: Types.ObjectId, status: RequestStatus = "pending"): NewHelpRequest => ({
  userId,
  category: "food",
  urgency: "high",
  description: "Hết đồ ăn",
  contactName: "Bình",
  contactPhone: "0912345678",
  location: { type: "Point", coordinates: [107.5909, 16.4637] },
  publicLocation: { type: "Point", coordinates: [107.594, 16.466] },
  status,
  statusHistory: [{ status, by: userId, at: new Date() }],
});

describe.skipIf(Boolean(skip))("helpRequest repository", () => {
  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await HelpRequestModel.deleteMany({});
  });

  test("create returns the stored request with its id and dates", async () => {
    const doc = await repo.create(request(owner));
    expect(doc._id).toBeInstanceOf(Types.ObjectId);
    expect(doc.assignedTo).toBeNull();
    expect(doc.createdAt).toBeInstanceOf(Date);
  });

  test("only pending and verified requests count as open, and only the owner's", async () => {
    const statuses: RequestStatus[] = [
      "pending",
      "verified",
      "completed",
      "rejected",
      "cancelled",
    ];
    for (const status of statuses) await repo.create(request(owner, status));
    await repo.create(request(other));

    expect(await repo.countOpenByUser(owner)).toBe(2);
    expect(await repo.countOpenByUser(String(other))).toBe(1);
  });

  test("lists one sender's open requests, oldest first", async () => {
    const a = await repo.create(request(owner));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const b = await repo.create(request(owner, "verified"));
    await repo.create(request(owner, "completed"));
    await repo.create(request(other));
    expect((await repo.listOpenByUser(owner)).map((d) => String(d._id))).toEqual([String(a._id), String(b._id)]);
  });

  test("lists the owner's requests newest first, up to the limit", async () => {
    const first = await repo.create(request(owner));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await repo.create(request(owner));
    await repo.create(request(other));

    const listed = await repo.listByUser(owner, 10);
    expect(listed.map((d) => String(d._id))).toEqual([String(second._id), String(first._id)]);
    expect(await repo.listByUser(owner, 1)).toHaveLength(1);
  });
  test("cancels only the owner's open request, and records who and when", async () => {
    const open = await repo.create(request(owner, "verified"));
    const done = await repo.create(request(owner, "completed"));
    const at = new Date("2026-12-08T03:00:00Z");

    expect(await repo.cancelOpen(String(open._id), other, at)).toBeNull();
    expect(await repo.cancelOpen(String(done._id), owner, at)).toBeNull();

    const cancelled = await repo.cancelOpen(String(open._id), owner, at);
    expect(cancelled?.status).toBe("cancelled");
    expect(cancelled?.statusHistory.at(-1)).toMatchObject({ status: "cancelled", by: owner, at });
    expect(await repo.cancelOpen(String(open._id), owner, at)).toBeNull();
  });

  test("finds a request only for its owner", async () => {
    const doc = await repo.create(request(owner));
    expect((await repo.findByIdForUser(String(doc._id), owner))?.contactName).toBe("Bình");
    expect(await repo.findByIdForUser(String(doc._id), other)).toBeNull();
  });

  test("an admin's move happens only from the status they saw, once", async () => {
    const doc = await repo.create(request(owner));
    const admin = new Types.ObjectId();
    const team = new Types.ObjectId();
    const at = new Date("2026-12-08T03:00:00Z");
    const change = { status: "verified" as const, by: admin, note: "Đã gọi", at };

    const moved = await repo.transition(String(doc._id), "pending", change, { teamId: team, assignedBy: admin, assignedAt: at });
    expect(moved).toMatchObject({ status: "verified", teamId: team, assignedBy: admin });
    expect(moved?.statusHistory.at(-1)).toMatchObject({ status: "verified", by: admin, note: "Đã gọi" });
    // A second admin who also saw "pending" changes nothing.
    expect(await repo.transition(String(doc._id), "pending", { ...change, status: "rejected", reason: "incorrect" })).toBeNull();
    expect((await repo.findById(doc._id))?.statusHistory).toHaveLength(2);
  });

  test("a team goes only to an open request, and can be taken back", async () => {
    const open = await repo.create(request(owner, "verified"));
    const done = await repo.create(request(owner, "completed"));
    const team = new Types.ObjectId();
    const admin = new Types.ObjectId();
    const at = new Date();

    expect(await repo.assignOpen(String(done._id), team, admin, at)).toBeNull();
    expect(await repo.assignOpen(String(open._id), team, admin, at)).toMatchObject({ teamId: team, assignedBy: admin });
    expect(await repo.assignOpen(String(open._id), null, admin, at)).toMatchObject({ teamId: null, assignedBy: null, assignedAt: null });
  });

  test("counts each team's open requests, and each sender's requests", async () => {
    const [a, b, idle] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    for (const [status, team] of [["pending", a], ["completed", a], ["verified", b], ["completed", idle], ["rejected", null]] as const) {
      const doc = await repo.create(request(owner, status));
      if (team) await HelpRequestModel.updateOne({ _id: doc._id }, { teamId: team });
    }
    const all = await repo.countOpenByTeam();
    expect([all.get(String(a)), all.get(String(b)), all.has(String(idle))]).toEqual([1, 1, false]);
    expect([...(await repo.countOpenByTeam([b])).keys()]).toEqual([String(b)]);
    expect(await repo.countsByUser(owner)).toEqual({ total: 5, open: 2, rejected: 1 });
  });

  test("a team holds one open request at most; closed ones do not count", async () => {
    const team = new Types.ObjectId();
    const give = async (status: "pending" | "verified" | "completed") =>
      HelpRequestModel.updateOne({ _id: (await repo.create(request(owner, status)))._id }, { teamId: team });

    await give("completed");
    await give("completed");
    await give("verified");
    await expect(give("pending")).rejects.toMatchObject({ code: 11000 });
    await expect(HelpRequestModel.updateMany({}, { teamId: null })).resolves.toBeTruthy();
  });

  test("lists open requests and closed ones newest first, closed by page", async () => {
    const first = await repo.create(request(owner));
    const second = await repo.create(request(owner, "verified"));
    const closed = [];
    for (const status of ["completed", "rejected", "cancelled"] as const) closed.push(await repo.create(request(owner, status)));

    expect((await repo.listOpen(10)).map((d) => String(d._id))).toEqual([String(second._id), String(first._id)]);
    const page = await repo.listClosed({ limit: 2 });
    expect(page.map((d) => d.status)).toEqual(["cancelled", "rejected"]);
    const next = await repo.listClosed({ limit: 2, before: String(page[1]._id) });
    expect(next.map((d) => d.status)).toEqual(["completed"]);
    expect((await repo.listClosed({ status: "rejected", limit: 5 })).map((d) => String(d._id))).toEqual([String(closed[1]._id)]);
  });

  test("finds other open requests within the distance, nearest first", async () => {
    const here = await repo.create({ ...request(owner), location: place() });
    const near = await repo.create({ ...request(other), location: place(16.4647) }); // ~111 m
    await repo.create({ ...request(other), location: place(16.4627 - 0.0005) }); // ~167 m
    await repo.create({ ...request(other, "completed"), location: place(16.4638) }); // closed
    await repo.create({ ...request(other), location: place(16.4737) }); // ~1.1 km

    const found = await repo.findNearbyOpen(here.location, here._id, 300, 5);
    expect(found).toHaveLength(2);
    expect(String(found[0]._id)).toBe(String(near._id));
    expect(found[0].distanceM).toBeGreaterThan(100);
    expect(found[0].distanceM).toBeLessThan(120);
  });

  test("counts what was sent in the window, by status, need, reason and Vietnamese day", async () => {
    const MIN = 60_000;
    // A request sent at `createdAt` whose status moved as `steps` says, `[status, minutes after sending]`.
    const sent = (createdAt: string, steps: [RequestStatus, number][], extra: Partial<HelpRequestDoc> = {}) => {
      const at0 = new Date(createdAt).getTime();
      const [status] = steps.at(-1)!;
      return {
        ...request(owner, status),
        statusHistory: steps.map(([s, m]) => ({ status: s, by: owner, at: new Date(at0 + m * MIN) })),
        rejectReason: null,
        createdAt: new Date(at0),
        updatedAt: new Date(at0),
        ...extra,
      };
    };
    const day = "2026-12-03T01:00:00Z"; // 08:00 on 3/12 in Vietnam
    // Written straight to the collection: Mongoose would stamp createdAt with the time of the test.
    await HelpRequestModel.collection.insertMany([
      sent(day, [["pending", 0], ["verified", 10], ["completed", 70]]), // A
      sent(day, [["pending", 0], ["verified", 20], ["rejected", 30]], { rejectReason: "incorrect" }), // B
      sent(day, [["pending", 0], ["verified", 15], ["completed", 75]]), // E
      sent("2026-12-03T17:30:00Z", [["pending", 0]], { category: "medical" }), // C: 00:30 on 4/12 in Vietnam
      sent("2026-12-01T00:00:00Z", [["pending", 0], ["cancelled", 5]]), // D: before the window
    ]);

    const row = await repo.statsBetween(new Date("2026-12-02T17:00:00Z"), new Date("2026-12-09T03:17:00Z"), "day");
    expect(row.total).toBe(4);
    expect(row.byStatus).toEqual({ completed: 2, rejected: 1, pending: 1 });
    expect(row.byCategory).toEqual({ food: 3, medical: 1 });
    expect(row.rejectedByReason).toEqual({ incorrect: 1 });
    // Sent → verified: 10, 15, 20 min. Verified → done: only A and E, both 60 min (B was refused).
    expect(row.medians).toEqual({ toVerifiedMs: 15 * MIN, toCompletedMs: 60 * MIN });
    expect(row.series.map((s) => [s.start.toISOString(), s.completed, s.closedOther, s.open, s.verified])).toEqual([
      ["2026-12-02T17:00:00.000Z", 2, 1, 0, 3],
      ["2026-12-03T17:00:00.000Z", 0, 0, 1, 0],
    ]);
    expect(row.series[0].medianToVerifiedMs).toBe(15 * MIN);
    expect(row.series[1].medianToVerifiedMs).toBeNull();
    expect(await repo.countCreatedBetween(new Date("2026-11-25T17:00:00Z"), new Date("2026-12-02T17:00:00Z"))).toBe(1);
  });

  test("a window with nothing sent is all zeros and no medians", async () => {
    const row = await repo.statsBetween(new Date("2026-12-02T17:00:00Z"), new Date("2026-12-09T03:17:00Z"), "day");
    expect(row).toEqual({
      total: 0,
      byStatus: {},
      byCategory: {},
      rejectedByReason: {},
      medians: { toVerifiedMs: null, toCompletedMs: null },
      series: [],
    });
  });
});
