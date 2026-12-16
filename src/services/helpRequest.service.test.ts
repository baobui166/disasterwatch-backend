import { Types } from "mongoose";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import { toHelpRequestDto } from "./helpRequest.dto.ts";
import service, { acceptQueuedAt, blurLocation, type NewRequestInput } from "./helpRequest.service.ts";

// No database here: the transaction runs its work once, with a stand-in
// session. helpRequest.service.db.test.ts runs the real one.
vi.mock("../helper/withTransaction.ts", () => ({
  withTransaction: (work: (ctx: object) => unknown) => work({ session: "test-session", after: [] }),
}));

const USER_ID = new Types.ObjectId().toHexString();
const INPUT: NewRequestInput = {
  category: "food",
  urgency: "high",
  description: "Nhà ngập 1,5 m, hết nước và đồ ăn",
  contactName: "Nguyễn Văn Bình",
  contactPhone: "0912345678",
  location: { lat: 16.4637, lng: 107.5909 },
};

// Great-circle distance in metres.
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
};

afterEach(() => {
  vi.restoreAllMocks();
});

test.each([0, 0.25, 0.5, 0.75, 0.999])("the public place is 300-500 m off (random %s)", (r) => {
  const real = { lat: 16.4637, lng: 107.5909 };
  const [lng, lat] = blurLocation(real, () => r).coordinates;
  const d = metres(real, { lat, lng });
  expect(d).toBeGreaterThanOrEqual(295);
  expect(d).toBeLessThanOrEqual(505);
});

test("the public place stays a valid point near the date line and the poles", () => {
  const [lng, lat] = blurLocation({ lat: 89.999, lng: 179.999 }, () => 0.2).coordinates;
  expect(lat).toBeLessThanOrEqual(90);
  expect(lng).toBeGreaterThanOrEqual(-180);
  expect(lng).toBeLessThan(180);
});

const stored = (over: Partial<HelpRequestDoc> = {}): HelpRequestDoc => ({
  _id: new Types.ObjectId(),
  userId: new Types.ObjectId(USER_ID),
  category: "food",
  urgency: "high",
  description: INPUT.description,
  contactName: INPUT.contactName,
  contactPhone: INPUT.contactPhone,
  location: { type: "Point", coordinates: [107.5909, 16.4637] },
  publicLocation: { type: "Point", coordinates: [107.594, 16.466] },
  status: "pending",
  assignedTo: null,
  teamId: null,
  assignedBy: null,
  assignedAt: null,
  rejectReason: null,
  duplicateOf: null,
  statusHistory: [{ status: "pending", by: new Types.ObjectId(USER_ID), at: new Date() }],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

const mockUser = (phone: string, isBanned = false) =>
  vi
    .spyOn(userRepo, "lockForNewRequest")
    .mockResolvedValue({ _id: new Types.ObjectId(USER_ID), phone, isBanned } as never);

beforeEach(() => {
  mockUser("0987654321");
});

test("stores the real place, a blurred one and the first status", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  const create = vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  mockUser("0987654321");

  const dto = toHelpRequestDto((await service.create(USER_ID, INPUT)).doc);

  const saved = create.mock.calls[0][0];
  expect(saved.location).toEqual({ type: "Point", coordinates: [107.5909, 16.4637] });
  expect(saved.publicLocation.coordinates).not.toEqual(saved.location.coordinates);
  expect(saved.status).toBe("pending");
  expect(saved.statusHistory).toEqual([
    { status: "pending", by: new Types.ObjectId(USER_ID), at: expect.any(Date) },
  ]);
  expect(dto.location).toEqual({ lat: 16.4637, lng: 107.5909 });
  expect(dto).not.toHaveProperty("publicLocation");
  expect(dto).not.toHaveProperty("userId");
});

test("refuses a sixth open request with OPEN_REQUESTS_LIMIT", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(5);
  const create = vi.spyOn(helpRequestRepo, "create");

  await expect(service.create(USER_ID, INPUT)).rejects.toMatchObject({
    status: 409,
    code: "OPEN_REQUESTS_LIMIT",
    details: { limit: 5 },
  });
  expect(create).not.toHaveBeenCalled();
});

test("an account blocked while its request was on the way stores nothing: 403", async () => {
  mockUser("0987654321", true);
  const count = vi.spyOn(helpRequestRepo, "countOpenByUser");
  const create = vi.spyOn(helpRequestRepo, "create");

  await expect(service.create(USER_ID, INPUT)).rejects.toMatchObject({ status: 403 });
  expect(count).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

test("counts and stores inside the account's transaction", async () => {
  const count = vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  const create = vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));

  await service.create(USER_ID, INPUT);
  expect(userRepo.lockForNewRequest).toHaveBeenCalledWith(USER_ID, "test-session");
  expect(count).toHaveBeenCalledWith(USER_ID, "test-session");
  expect(create.mock.calls[0][1]).toBe("test-session");
});

test("an account without a phone number keeps the one given", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  mockUser("");
  const update = vi.spyOn(userRepo, "updateById").mockResolvedValue(null);

  await service.create(USER_ID, INPUT);
  expect(update).toHaveBeenCalledWith(USER_ID, { phone: "0912345678" }, "test-session");
});

test("an account's own phone number is never replaced", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  mockUser("0987654321");
  const update = vi.spyOn(userRepo, "updateById");

  await service.create(USER_ID, INPUT);
  expect(update).not.toHaveBeenCalled();
});

const CLIENT_ID = "6f1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";

test("a resend with the same clientRequestId gives the stored request back, created false", async () => {
  const existing = stored({ clientRequestId: CLIENT_ID });
  const find = vi.spyOn(helpRequestRepo, "findByClientId").mockResolvedValue(existing);
  const count = vi.spyOn(helpRequestRepo, "countOpenByUser");
  const create = vi.spyOn(helpRequestRepo, "create");

  const result = await service.create(USER_ID, { ...INPUT, clientRequestId: CLIENT_ID });

  expect(find).toHaveBeenCalledWith(USER_ID, CLIENT_ID, "test-session");
  expect(result).toEqual({ doc: existing, created: false });
  expect(count).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

test("a resend is answered even at the open limit", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(5);
  vi.spyOn(helpRequestRepo, "findByClientId").mockResolvedValue(stored({ clientRequestId: CLIENT_ID }));

  await expect(service.create(USER_ID, { ...INPUT, clientRequestId: CLIENT_ID })).resolves.toMatchObject({
    created: false,
  });
});

test("a new clientRequestId is stored with the request, created true", async () => {
  vi.spyOn(helpRequestRepo, "findByClientId").mockResolvedValue(null);
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  const create = vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));

  const result = await service.create(USER_ID, { ...INPUT, clientRequestId: CLIENT_ID });

  expect(create.mock.calls[0][0].clientRequestId).toBe(CLIENT_ID);
  expect(result.created).toBe(true);
});

test("without a clientRequestId nothing is looked up", async () => {
  const find = vi.spyOn(helpRequestRepo, "findByClientId");
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));

  await expect(service.create(USER_ID, INPUT)).resolves.toMatchObject({ created: true });
  expect(find).not.toHaveBeenCalled();
});

const NOW = new Date("2026-12-16T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

test.each([
  ["missing", undefined, null],
  ["1 minute ago", ago(MINUTE), null],
  ["2 minutes ago", ago(2 * MINUTE), ago(2 * MINUTE)],
  ["7 days ago", ago(7 * DAY), ago(7 * DAY)],
  ["7 days and 1 second ago", ago(7 * DAY + 1000), null],
  ["5 minutes ahead", ago(-5 * MINUTE), null],
])("acceptQueuedAt keeps only 2 minutes to 7 days back: %s", (_name, queuedAt, expected) => {
  expect(acceptQueuedAt(queuedAt, NOW)).toEqual(expected);
});

test("a queuedAt in range is stored with the request", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  const create = vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  const queuedAt = new Date(Date.now() - 30 * MINUTE);

  await service.create(USER_ID, { ...INPUT, queuedAt });
  expect(create.mock.calls[0][0].queuedAt).toEqual(queuedAt);
});
