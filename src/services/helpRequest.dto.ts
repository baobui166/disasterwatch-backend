import type { GeoPoint, HelpRequestDoc } from "../model/helpRequest.model.ts";
import type { TeamDoc } from "../model/team.model.ts";

const latLng = ({ coordinates: [lng, lat] }: GeoPoint) => ({ lat, lng });

// What everyone who may see a request gets. The blurred place stays on the
// server. Requests stored before the admin fields existed read them as null.
const common = (doc: HelpRequestDoc) => ({
  id: String(doc._id),
  category: doc.category,
  urgency: doc.urgency,
  description: doc.description,
  contactName: doc.contactName,
  contactPhone: doc.contactPhone,
  location: latLng(doc.location),
  status: doc.status,
  rejectReason: doc.rejectReason ?? null,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

// The sender's view. The admins' notes and ids stay hidden (decided
// 2026-12-08); the team shows while it is on its way.
export const toHelpRequestDto = (doc: HelpRequestDoc, team: TeamDoc | null = null) => ({
  ...common(doc),
  clientRequestId: doc.clientRequestId ?? null,
  team:
    doc.status === "verified" && team ? { name: team.name, leaderPhone: team.leaderPhone } : null,
  statusHistory: doc.statusHistory.map(({ status, reason, at }) => ({
    status,
    reason: reason ?? null,
    at,
  })),
});

// The admins' view: everything, with ids they resolve to names and teams.
export const toAdminRequestDto = (doc: HelpRequestDoc) => ({
  ...common(doc),
  senderId: String(doc.userId),
  teamId: doc.teamId ? String(doc.teamId) : null,
  assignedAt: doc.assignedAt ?? null,
  duplicateOf: doc.duplicateOf ? String(doc.duplicateOf) : null,
  queuedAt: doc.queuedAt ?? null,
  statusHistory: doc.statusHistory.map(({ status, reason, note, by, at }) => ({
    status,
    reason: reason ?? null,
    note: note ?? null,
    by: String(by),
    at,
  })),
});

export const toTeamDto = (team: TeamDoc, openCount = 0) => ({
  id: String(team._id),
  name: team.name,
  leaderPhone: team.leaderPhone,
  base: latLng(team.base),
  radiusKm: team.radiusKm,
  categories: team.categories,
  active: team.active,
  openCount,
});

export type HelpRequestDto = ReturnType<typeof toHelpRequestDto>;
export type AdminRequestDto = ReturnType<typeof toAdminRequestDto>;
export type TeamDto = ReturnType<typeof toTeamDto>;
