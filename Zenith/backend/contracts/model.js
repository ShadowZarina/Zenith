import { ApiError } from "./errors.js";

export const collections = Object.freeze({ universes: "universes" });
export const UNIVERSE_SCHEMA_VERSION = 2;
export const MAX_UNIVERSE_BSON_BYTES = 12 * 1024 * 1024;
export const MAX_UNIVERSE_METADATA_BYTES = 128 * 1024;
export const MAX_UNIVERSE_CONTENT_BYTES = MAX_UNIVERSE_BSON_BYTES - MAX_UNIVERSE_METADATA_BYTES;

export const roles = Object.freeze({ owner: "owner", viewer: "viewer" });
export const viewerAccessModes = Object.freeze({ key: "key", public: "public", off: "off" });
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const starColors = Object.freeze(["iris", "sky", "rose", "sage", "gold"]);
export const universeStates = Object.freeze({ active: "active", deleting: "deleting" });
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_JSON_BYTES = 1024 * 1024;
export const limits = Object.freeze({
  id: 96,
  name: 120,
  description: 2000,
  label: 120,
  tags: 12,
  tagLength: 40,
  stars: 500,
  connections: 2000,
  coordinate: 1_000_000,
  galaxies: 16,
  systems: 64,
  sessions: 64,
  viewerSessions: 63,
});

export function isDomainId(value) {
  return typeof value === "string" && value.length <= limits.id && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value);
}

export function validateName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > limits.name || !name.isWellFormed()) {
    throw new ApiError("INVALID_REQUEST", { field: "name" });
  }
  return name;
}

export function normalizeRoomCode(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(code) ? code : null;
}

export function isRevision(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function isStarColor(value) {
  return typeof value === "string" && starColors.includes(value);
}

export function permissionsForRole(role) {
  return { canEdit: role === roles.owner, canManageAccess: role === roles.owner };
}

export function isGrantCurrent(session, universe, now) {
  if (!session || !universe || universe.schemaVersion !== UNIVERSE_SCHEMA_VERSION || universe.state !== universeStates.active || session.universeId !== universe._id) return false;
  if (session.role !== roles.owner && session.role !== roles.viewer) return false;
  const credential = universe.credentials?.[session.role];
  if (session.revokedAt !== null
    || !(session.expiresAt instanceof Date)
    || session.expiresAt <= now
    || !Number.isSafeInteger(session.credentialVersion)
    || session.credentialVersion < 1
    || session.credentialVersion !== credential?.version) {
    return false;
  }
  if (session.role === roles.owner) {
    return typeof credential?.verifier === "string" && credential.verifier.length > 0;
  }
  if (universe.viewerAccess === viewerAccessModes.public) return true;
  if (universe.viewerAccess === viewerAccessModes.key) {
    return typeof credential?.verifier === "string" && credential.verifier.length > 0;
  }
  return false;
}

// Verify the grant against the current authoritative universe document.
export function isSessionCurrent(session, universe, now = new Date()) {
  if (!session || typeof session.tokenVerifier !== "string" || !session.tokenVerifier || !Array.isArray(universe?.sessions)) return false;
  const stored = universe.sessions.find((grant) => grant._id === session._id && grant.tokenVerifier === session.tokenVerifier);
  return isGrantCurrent(session, universe, now)
    && isGrantCurrent(stored, universe, now)
    && stored.role === session.role
    && stored.credentialVersion === session.credentialVersion;
}

export function findCurrentSession(universe, tokenVerifier, now = new Date()) {
  if (typeof tokenVerifier !== "string" || !tokenVerifier || !Array.isArray(universe?.sessions)) return null;
  const session = universe.sessions.find((grant) => grant.tokenVerifier === tokenVerifier);
  return isGrantCurrent(session, universe, now) ? session : null;
}

export function currentSessionGrants(universe, now = new Date()) {
  return (universe.sessions ?? []).filter((grant) => isGrantCurrent(grant, universe, now));
}

export function projectUniverse(record) {
  return { id: record._id, name: record.name, roomCode: record.roomCode, viewerAccess: record.viewerAccess };
}

export function projectGalaxy(record) {
  return { id: record._id, name: record.name, universeId: record.universeId };
}

export function projectSystem(record) {
  return {
    id: record._id,
    name: record.name,
    universeId: record.universeId,
    galaxyId: record.galaxyId,
    isDefault: record.isDefault,
  };
}

// Graph records have already passed snapshot validation. Select their public fields explicitly.
export function projectSystemSnapshot(record) {
  return {
    system: projectSystem(record),
    revision: record.revision,
    graph: {
      stars: record.stars.map((star) => ({
        id: star.id, name: star.name, galaxyId: star.galaxyId, systemId: star.systemId,
        position: { x: star.position.x, y: star.position.y },
        ...(star.color === undefined ? {} : { color: star.color }),
        ...(star.description === undefined ? {} : { description: star.description }),
        ...(star.tags === undefined ? {} : { tags: [...star.tags] }),
      })),
      connections: record.connections.map((edge) => ({
        id: edge.id, source: edge.source, target: edge.target,
        ...(edge.label === undefined ? {} : { label: edge.label }),
        tags: [...edge.tags],
      })),
    },
  };
}

export function systemUpdatedEvent(universeId, systemId, revision) {
  return { type: "system.updated", universeId, systemId, revision };
}

export function hierarchyUpdatedEvent(universeId) {
  return { type: "hierarchy.updated", universeId };
}
