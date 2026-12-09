import type { IncomingMessage, Server as HttpServer } from "node:http";
import cookieParser from "cookie-parser";
import { Server } from "socket.io";
import { ACCESS_TOKEN_COOKIE, type Session, verifySession } from "../authentication/authUtils.ts";
import { ALLOWED_ORIGINS } from "../config/cors.config.ts";
import { ErrorResponse } from "../core/error.response.ts";
import myLogger from "../logger/myLogger.log.ts";
import type { DisasterEventDoc } from "../model/disasterEvent.model.ts";
import { toEventDto } from "../services/event.service.ts";
import type { HelpRequestDoc } from "../model/helpRequest.model.ts";
import type { TeamDoc } from "../model/team.model.ts";
import {
  type TeamDto,
  toAdminRequestDto,
  toHelpRequestDto,
} from "../services/helpRequest.dto.ts";

// Realtime (Socket.IO), project-spec section 9. Every client joins `public`.
// A client that sends its user id (`auth.userId`, the same id as the
// x-client-id header) must also carry a valid access-token cookie; it then
// joins `user:{id}`, and `admin` if that is its role.

export const ROOMS = {
  public: "public",
  admin: "admin",
  user: (userId: string) => `user:${userId}`,
} as const;

// Why a connection was refused. One word for every case, like the HTTP API's
// generic messages; the client answers it by renewing its session.
export const UNAUTHORIZED = "unauthorized";

let io: Server | null = null;

// Attaches the socket server to the HTTP server. Only server.ts calls it: in
// tests and scripts there is no socket, and publishing does nothing.
export function initRealtime(server: HttpServer): Server {
  const realtime = new Server(server, {
    cors: {
      origin: (origin, callback) => callback(null, !origin || ALLOWED_ORIGINS.includes(origin)),
      credentials: true,
    },
  });
  // The token is the same httpOnly cookie the HTTP API reads.
  realtime.engine.use(cookieParser());

  realtime.use((socket, next) => {
    const userId: unknown = socket.handshake.auth?.userId;
    if (userId === undefined || userId === null) return next(); // a guest
    const cookies = (socket.request as IncomingMessage & { cookies?: Record<string, string> }).cookies;
    verifySession(userId, cookies?.[ACCESS_TOKEN_COOKIE]).then(
      ({ user, expiresAt }) => {
        socket.data.user = user;
        // The rooms are settled at connect. Ending the connection with the
        // token makes the client renew it and connect again, so a changed
        // role or a ban applies within one token's life.
        if (expiresAt) {
          const timer = setTimeout(() => socket.disconnect(true), expiresAt.getTime() - Date.now());
          socket.once("disconnect", () => clearTimeout(timer));
        }
        next();
      },
      (error: unknown) => {
        if (!(error instanceof ErrorResponse)) {
          myLogger.error(`socket session check failed: ${String(error)}`, "realtime");
        }
        next(new Error(UNAUTHORIZED));
      },
    );
  });

  realtime.on("connection", (socket) => {
    const rooms: string[] = [ROOMS.public];
    const user = socket.data.user as Session["user"] | undefined;
    if (user) {
      rooms.push(ROOMS.user(user.userId));
      if (user.role === "admin") rooms.push(ROOMS.admin);
    }
    void socket.join(rooms);
  });

  io = realtime;
  myLogger.log("realtime socket ready", "realtime");
  return realtime;
}

export function closeRealtime(): Promise<void> {
  const server = io;
  io = null;
  return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
}

// A blocked account's open tabs are cut off at once. They reconnect, and the
// session check then refuses them (isBanned is read on every connect).
export function disconnectUser(userId: string): void {
  io?.in(ROOMS.user(userId)).disconnectSockets(true);
}

// New and changed disaster events, one message of each kind per batch (a
// first sync stores hundreds at once). Same shape as the REST API.
export function publishEvents({
  created,
  updated,
}: {
  created: DisasterEventDoc[];
  updated: DisasterEventDoc[];
}): void {
  if (!io) return;
  if (created.length) io.to(ROOMS.public).emit("event:new", created.map(toEventDto));
  if (updated.length) io.to(ROOMS.public).emit("event:updated", updated.map(toEventDto));
}

// The admins' events carry the admins' view of a request (notes, ids) and are
// named apart from the sender's, so an admin who also sent a request never
// mixes the two views up.

// A help request just sent, in full, for the admins (project-spec section 9).
export function publishNewRequest(request: HelpRequestDoc): void {
  io?.to(ROOMS.admin).emit("admin:request:new", toAdminRequestDto(request));
}

// A request changed (status, or the team sent): its sender, in every tab they
// have open, gets their view of it, and the admins theirs.
export function publishRequestChanged(request: HelpRequestDoc, team: TeamDoc | null): void {
  if (!io) return;
  io.to(ROOMS.user(String(request.userId))).emit("request:updated", toHelpRequestDto(request, team));
  io.to(ROOMS.admin).emit("admin:request:updated", toAdminRequestDto(request));
}

// A team was added or edited.
export function publishTeamChanged(team: TeamDto): void {
  io?.to(ROOMS.admin).emit("admin:team:updated", team);
}
