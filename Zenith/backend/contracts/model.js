export const collections = Object.freeze({
  universes: "universes",
  galaxies: "galaxies",
  systems: "starSystems",
  sessions: "sessions",
});

export const roles = Object.freeze({ owner: "owner", viewer: "viewer" });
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
});

export function isDomainId(value) {
  return typeof value === "string" && value.length <= limits.id && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value);
}

export function normalizeRoomCode(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[0-9A-F]{12}$/.test(code) ? code : null;
}

export function isRevision(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function permissionsForRole(role) {
  return { canEdit: role === roles.owner, canManageAccess: role === roles.owner };
}

// Call only after looking up the session by its verified opaque token.
export function isSessionCurrent(session, universe, now = new Date()) {
  if (!session || !universe || universe.state !== universeStates.active || session.universeId !== universe._id) return false;
  if (session.role !== roles.owner && session.role !== roles.viewer) return false;
  const credential = universe.credentials?.[session.role];
  return session.revokedAt === null
    && session.expiresAt instanceof Date
    && session.expiresAt > now
    && typeof credential?.verifier === "string"
    && credential.verifier.length > 0
    && Number.isSafeInteger(session.credentialVersion)
    && session.credentialVersion >= 1
    && session.credentialVersion === credential.version;
}

export function projectUniverse(record) {
  return { id: record._id, name: record.name, roomCode: record.roomCode };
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
