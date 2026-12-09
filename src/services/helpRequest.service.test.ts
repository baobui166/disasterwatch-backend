import { Types } from "mongoose";
import { afterEach, expect, test, vi } from "vitest";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import helpRequestRepo from "../repositories/helpRequest.repository.ts";
import userRepo from "../repositories/user.repository.ts";
import { toHelpRequestDto } from "./helpRequest.dto.ts";
import service, { blurLocation, type NewRequestInput } from "./helpRequest.service.ts";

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

const mockUser = (phone: string) =>
  vi.spyOn(userRepo, "findById").mockResolvedValue({ _id: new Types.ObjectId(USER_ID), phone } as never);

test("stores the real place, a blurred one and the first status", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  const create = vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  mockUser("0987654321");

  const dto = toHelpRequestDto(await service.create(USER_ID, INPUT));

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

test("an account without a phone number keeps the one given", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  mockUser("");
  const update = vi.spyOn(userRepo, "updateById").mockResolvedValue(null);

  await service.create(USER_ID, INPUT);
  expect(update).toHaveBeenCalledWith(USER_ID, { phone: "0912345678" });
});

test("an account's own phone number is never replaced", async () => {
  vi.spyOn(helpRequestRepo, "countOpenByUser").mockResolvedValue(0);
  vi.spyOn(helpRequestRepo, "create").mockImplementation(async (p) => stored(p));
  mockUser("0987654321");
  const update = vi.spyOn(userRepo, "updateById");

  await service.create(USER_ID, INPUT);
  expect(update).not.toHaveBeenCalled();
});
