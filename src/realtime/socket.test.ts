import crypto from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import JWT from "jsonwebtoken";
import { Types } from "mongoose";
import type { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createTokenPair } from "../authentication/authUtils.ts";
import type { DisasterEventDoc } from "../model/disasterEvent.model.ts";
import userModel from "../model/user.model.ts";
import keyTokenService from "../services/keyToken.service.ts";
import { closeRealtime, disconnectUser, initRealtime, publishEvents } from "./socket.ts";

const ID = "a".repeat(24);
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "pkcs1", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
const token = () => createTokenPair({ userId: ID }, publicKey, privateKey).accessToken;

let server: HttpServer;
let io: Server;
const clients: Socket[] = [];

beforeEach(async () => {
  server = createServer();
  io = initRealtime(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
});

afterEach(async () => {
  clients.splice(0).forEach((client) => client.disconnect());
  await closeRealtime();
  vi.restoreAllMocks();
});

// A client as the browser makes it: the user id in `auth`, the token in the cookie.
const open = ({ userId, accessToken }: { userId?: string; accessToken?: string } = {}) => {
  const client = connect(`http://localhost:${(server.address() as AddressInfo).port}`, {
    transports: ["websocket"],
    auth: userId ? { userId } : {},
    extraHeaders: accessToken ? { cookie: `accessToken=${accessToken}` } : {},
  });
  clients.push(client);
  return client;
};

const connected = (client: Socket) =>
  new Promise<void>((resolve, reject) => {
    client.once("connect", () => resolve());
    client.once("connect_error", reject);
  });

const refused = (client: Socket) =>
  new Promise<Error>((resolve, reject) => {
    client.once("connect", () => reject(new Error("connected")));
    client.once("connect_error", resolve);
  });

const account = (user: { role: string; isBanned?: boolean } | null) => {
  vi.spyOn(keyTokenService, "findByUserID").mockResolvedValue({ _id: "k", publicKey } as never);
  vi.spyOn(userModel, "findById").mockImplementation(
    (() => ({ select: () => ({ lean: async () => user && { isBanned: false, ...user } }) })) as never,
  );
};

// The rooms the server put this client in (the socket's own id room left out).
const roomsOf = async (client: Socket) => {
  const [socket] = await io.in(client.id as string).fetchSockets();
  return [...socket.rooms].filter((room) => room !== client.id).sort();
};

// The server joins rooms as the socket connects; give it that moment.
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const doc = (externalId: string) =>
  ({
    _id: new Types.ObjectId(),
    source: "gdacs",
    externalId,
    type: "flood",
    alertLevel: "green",
    title: `Flood ${externalId}`,
    location: { type: "Point", coordinates: [106, 16] },
    zones: [],
    startedAt: new Date("2026-12-01T00:00:00Z"),
    sourceUpdatedAt: new Date("2026-12-02T00:00:00Z"),
  }) as unknown as DisasterEventDoc;

test("a guest connects without a session and is only in the public room", async () => {
  const client = open();
  await connected(client);
  await settle();
  expect(await roomsOf(client)).toEqual(["public"]);
});

test("a signed-in citizen also gets their own room", async () => {
  account({ role: "citizen" });
  const client = open({ userId: ID, accessToken: token() });
  await connected(client);
  await settle();
  expect(await roomsOf(client)).toEqual(["public", `user:${ID}`]);
});

test("an admin also joins the admin room", async () => {
  account({ role: "admin" });
  const client = open({ userId: ID, accessToken: token() });
  await connected(client);
  await settle();
  expect(await roomsOf(client)).toEqual(["admin", "public", `user:${ID}`]);
});

test("a session that does not check out is refused, so the client can renew it", async () => {
  const cases = [
    () => open({ userId: ID }), // no cookie
    () => open({ userId: ID, accessToken: "forged" }),
    () => open({ userId: "b".repeat(24), accessToken: token() }), // someone else's token
  ];
  for (const make of cases) {
    account({ role: "admin" });
    expect((await refused(make())).message).toBe("unauthorized");
    vi.restoreAllMocks();
  }
});

test("a blocked account is refused", async () => {
  account({ role: "citizen", isBanned: true });
  expect((await refused(open({ userId: ID, accessToken: token() }))).message).toBe("unauthorized");
});

test("the server drops the socket when its access token runs out", async () => {
  account({ role: "admin" });
  // `exp` is in whole seconds: 2 leaves at least one second to connect in,
  // where 1 could leave a few milliseconds when signed late in a second.
  const shortLived = JWT.sign({ userId: ID }, privateKey, { algorithm: "RS256", expiresIn: 2 });
  const client = open({ userId: ID, accessToken: shortLived });
  await connected(client);
  const reason = await new Promise((resolve) => client.once("disconnect", resolve));
  expect(reason).toBe("io server disconnect");
});

test("a blocked user's open sockets are closed, and no one else's", async () => {
  account({ role: "citizen" });
  const client = open({ userId: ID, accessToken: token() });
  const guest = open();
  await Promise.all([connected(client), connected(guest)]);
  await settle();
  const closed = new Promise((resolve) => client.once("disconnect", resolve));

  disconnectUser(ID);

  await expect(closed).resolves.toBe("io server disconnect");
  expect(guest.connected).toBe(true);
});

test("every client gets new and revised events, in the API's shape", async () => {
  const client = open();
  await connected(client);
  const next = (name: string) =>
    new Promise<unknown[]>((resolve) => client.once(name, (payload: unknown[]) => resolve(payload)));
  const created = next("event:new");
  const updated = next("event:updated");
  await settle();
  publishEvents({ created: [doc("FL-1"), doc("FL-2")], updated: [doc("FL-3")] });

  expect(await created).toEqual([
    expect.objectContaining({ title: "Flood FL-1", alertLevel: "green", description: null }),
    expect.objectContaining({ title: "Flood FL-2" }),
  ]);
  expect(await updated).toEqual([expect.objectContaining({ title: "Flood FL-3" })]);
});

test("nothing is sent for a sync that changed nothing", async () => {
  const client = open();
  await connected(client);
  let messages = 0;
  client.onAny(() => messages++);
  await settle();
  publishEvents({ created: [], updated: [] });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(messages).toBe(0);
});
