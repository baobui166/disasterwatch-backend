import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import HelpRequestModel, { type RequestStatus } from "../model/helpRequest.model.ts";
import UserModel, { type UserDoc } from "../model/user.model.ts";
import { connect, disconnect, skip } from "../testing/db.ts";
import repo from "./user.repository.ts";

const person = (name: string, email: string, phone: string, createdAt: string) =>
  UserModel.create({ name, email, phone, passwordHash: "x", createdAt: new Date(createdAt) });

const requestOf = (user: UserDoc, status: RequestStatus) =>
  HelpRequestModel.create({
    userId: user._id,
    category: "food",
    urgency: "high",
    description: "Hết đồ ăn",
    contactName: user.name,
    contactPhone: "0912345678",
    location: { type: "Point", coordinates: [107.5909, 16.4637] },
    publicLocation: { type: "Point", coordinates: [107.594, 16.466] },
    status,
    statusHistory: [{ status, by: user._id, at: new Date() }],
  });

describe.skipIf(Boolean(skip))("user repository: the admins' list", () => {
  let binh: UserDoc;
  let hoa: UserDoc;
  let viet: UserDoc;

  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await Promise.all([UserModel.deleteMany({}), HelpRequestModel.deleteMany({})]);
    binh = await person("Bình", "binh@example.com", "0912345678", "2026-12-01");
    hoa = await person("Hoa", "hoa@example.com", "0905111222", "2026-12-02");
    viet = await person("Việt", "viet@example.com", "", "2026-12-03");
    for (const status of ["pending", "rejected", "rejected"] as const) await requestOf(binh, status);
    await requestOf(hoa, "completed");
  });

  test("lists users with their request counts, most refused first", async () => {
    const { users, total } = await repo.listForAdmin({ page: 1, limit: 50 });
    expect(total).toBe(3);
    // Việt and Hoa have none refused: the newer account first.
    expect(users.map((u) => u.name)).toEqual(["Bình", "Việt", "Hoa"]);
    expect(users[0].counts).toEqual({ total: 3, open: 1, rejected: 2 });
    expect(users[1].counts).toEqual({ total: 0, open: 0, rejected: 0 });
    expect(users[0]).not.toHaveProperty("passwordHash");
  });

  test("finds by name, email or phone, and takes the search as plain text", async () => {
    expect((await repo.listForAdmin({ q: "BÌNH", page: 1, limit: 50 })).total).toBe(1);
    expect((await repo.listForAdmin({ q: "hoa@example", page: 1, limit: 50 })).total).toBe(1);
    expect((await repo.listForAdmin({ q: "+84 912 345 678", page: 1, limit: 50 })).users[0].phone).toBe("0912345678");
    expect((await repo.listForAdmin({ q: ".*", page: 1, limit: 50 })).total).toBe(0);
    expect((await repo.listForAdmin({ q: "(", page: 1, limit: 50 })).total).toBe(0);
  });

  test("finds by part of a phone number, typed the way people write it", async () => {
    const names = async (q: string) => (await repo.listForAdmin({ q, page: 1, limit: 50 })).users.map((u) => u.name);
    expect(await names("+84 912")).toEqual(["Bình"]);
    expect(await names("+84912")).toEqual(["Bình"]);
    expect(await names("0905 111")).toEqual(["Hoa"]);
    expect(await names("345.678")).toEqual(["Bình"]);
    expect(await names("84")).toEqual([]);
  });

  test("filters the blocked, one user by id, pages, and sets the block", async () => {
    await repo.setBanned(viet._id, true);
    expect((await repo.listForAdmin({ banned: true, page: 1, limit: 50 })).users.map((u) => u.name)).toEqual(["Việt"]);
    expect((await repo.listForAdmin({ userId: hoa._id, page: 1, limit: 1 })).users.map((u) => u.name)).toEqual(["Hoa"]);
    const second = await repo.listForAdmin({ page: 2, limit: 2 });
    expect([second.total, second.users.length]).toEqual([3, 1]);
    expect((await repo.listForAdmin({ page: 9, limit: 2 })).users).toEqual([]);
    expect((await repo.setBanned(viet._id, false))?.isBanned).toBe(false);
  });

  test("counts every account and the blocked ones", async () => {
    await repo.setBanned(viet._id, true);
    expect(await repo.countAccounts()).toEqual({ total: 3, banned: 1 });
  });
});
