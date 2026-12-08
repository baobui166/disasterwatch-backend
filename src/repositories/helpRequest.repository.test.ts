import { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import HelpRequestModel, { type RequestStatus } from "../model/helpRequest.model.ts";
import { connect, disconnect, skip } from "../testing/db.ts";
import repo, { type NewHelpRequest } from "./helpRequest.repository.ts";

const owner = new Types.ObjectId();
const other = new Types.ObjectId();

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

  test("only pending, verified and in-progress requests count as open, and only the owner's", async () => {
    const statuses: RequestStatus[] = [
      "pending",
      "verified",
      "in_progress",
      "completed",
      "rejected",
      "cancelled",
    ];
    for (const status of statuses) await repo.create(request(owner, status));
    await repo.create(request(other));

    expect(await repo.countOpenByUser(owner)).toBe(3);
    expect(await repo.countOpenByUser(String(other))).toBe(1);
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
    const open = await repo.create(request(owner, "in_progress"));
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
});
