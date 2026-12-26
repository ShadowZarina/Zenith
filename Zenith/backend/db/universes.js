import { BSON } from "mongodb";
import { ApiError } from "../contracts/errors.js";
import {
  collections, isDomainId, isRevision, limits, MAX_UNIVERSE_CONTENT_BYTES,
  MAX_UNIVERSE_METADATA_BYTES, normalizeRoomCode, roles, UNIVERSE_SCHEMA_VERSION, universeStates,
} from "../contracts/model.js";

function recordIds(records, field) {
  if (!Array.isArray(records)) throw new TypeError(`Expected an array of ${field}.`);
  if (records.length > limits[field]) throw new ApiError("UNIVERSE_LIMIT", { field, limit: limits[field] });
  const ids = new Set();
  for (const record of records) {
    if (!isDomainId(record?._id) || ids.has(record._id)) throw new TypeError(`Invalid or duplicate ${field} ID.`);
    ids.add(record._id);
  }
  return ids;
}

export function assertUniverseAggregate(record) {
  if (record?.schemaVersion !== UNIVERSE_SCHEMA_VERSION || !isDomainId(record._id)
    || !isDomainId(record.creationAttemptId) || !record.roomCode || normalizeRoomCode(record.roomCode) !== record.roomCode
    || !isRevision(record.writeFence) || !Object.values(universeStates).includes(record.state)) {
    throw new TypeError("Expected a versioned universe aggregate.");
  }
  const galaxyIds = recordIds(record.galaxies, "galaxies");
  recordIds(record.systems, "systems");
  recordIds(record.sessions, "sessions");

  const defaults = new Set();
  for (const galaxy of record.galaxies) {
    if (galaxy.universeId !== record._id) throw new TypeError("Galaxy belongs to a different universe.");
  }
  for (const system of record.systems) {
    if (system.universeId !== record._id || !galaxyIds.has(system.galaxyId) || !isRevision(system.revision)
      || typeof system.isDefault !== "boolean" || !Array.isArray(system.stars) || !Array.isArray(system.connections)) {
      throw new TypeError("Invalid star system in universe aggregate.");
    }
    if (system.isDefault) {
      if (system.name !== "General" || defaults.has(system.galaxyId)) throw new TypeError("Each galaxy has exactly one default General system.");
      defaults.add(system.galaxyId);
    }
  }
  if (defaults.size !== galaxyIds.size) throw new TypeError("Each galaxy requires a default General system.");

  const tokens = new Set();
  let viewerCount = 0;
  for (const session of record.sessions) {
    if (session.universeId !== record._id || ![roles.owner, roles.viewer].includes(session.role)
      || typeof session.tokenVerifier !== "string" || !/^[a-f0-9]{64}$/.test(session.tokenVerifier) || tokens.has(session.tokenVerifier)
      || !Number.isSafeInteger(session.credentialVersion) || session.credentialVersion < 1
      || !(session.expiresAt instanceof Date) || !Number.isFinite(session.expiresAt.getTime())
      || (session.revokedAt !== null && (!(session.revokedAt instanceof Date) || !Number.isFinite(session.revokedAt.getTime())))) {
      throw new TypeError("Invalid or duplicate embedded session grant.");
    }
    tokens.add(session.tokenVerifier);
    if (session.role === roles.viewer) viewerCount++;
  }
  if (viewerCount > limits.viewerSessions) {
    throw new ApiError("UNIVERSE_LIMIT", { field: "viewerSessions", limit: limits.viewerSessions });
  }

  if (record.state === universeStates.deleting) {
    const { deletionStartedAt, credentials } = record;
    if (!(deletionStartedAt instanceof Date) || !Number.isFinite(deletionStartedAt.getTime())
      || record.sessions.length !== 0 || ["owner", "viewer", "recovery"].some((key) => credentials?.[key]?.verifier !== null)) {
      throw new TypeError("Deletion requires a timestamp and invalidated access.");
    }
  }

  // Reserve space for access changes even when the graphs fill their budget.
  // Measuring two BSON documents counts the five-byte document envelope twice.
  const { galaxies, systems, ...metadata } = record;
  if (BSON.calculateObjectSize({ galaxies, systems }) > MAX_UNIVERSE_CONTENT_BYTES) {
    throw new ApiError("UNIVERSE_LIMIT", { field: "hierarchy", limit: MAX_UNIVERSE_CONTENT_BYTES });
  }
  if (BSON.calculateObjectSize(metadata) > MAX_UNIVERSE_METADATA_BYTES) {
    throw new ApiError("UNIVERSE_LIMIT", { field: "metadata", limit: MAX_UNIVERSE_METADATA_BYTES });
  }
}

export async function insertUniverse(database, record) {
  if (record?.state !== universeStates.active || record.writeFence !== 0) throw new TypeError("A new universe must begin active at fence zero.");
  assertUniverseAggregate(record);
  await database.collection(collections.universes).insertOne(record);
}

// The caller authorizes the operation and builds its replacement from the exact
// current snapshot. Every mutation must use this same fence, including logout.
export async function commitUniverseMutation(database, current, candidate, now = new Date()) {
  if (current?.schemaVersion !== UNIVERSE_SCHEMA_VERSION || current.state !== universeStates.active
    || !isRevision(current.writeFence)) throw new TypeError("Expected an active universe snapshot.");
  if (current.writeFence === Number.MAX_SAFE_INTEGER) throw new ApiError("CONFLICT");
  if (candidate?._id !== current._id || candidate.schemaVersion !== current.schemaVersion
    || candidate.roomCode !== current.roomCode || candidate.creationAttemptId !== current.creationAttemptId
    || candidate.writeFence !== current.writeFence) throw new TypeError("A mutation must preserve universe identity and start at the current fence.");

  const next = { ...candidate, createdAt: current.createdAt, updatedAt: now, writeFence: current.writeFence + 1 };
  assertUniverseAggregate(next);
  if (next.state === universeStates.deleting) {
    for (const key of ["owner", "viewer", "recovery"]) {
      const version = next.credentials[key].version;
      if (!Number.isSafeInteger(version) || version !== current.credentials[key].version + 1) {
        throw new TypeError("Deletion requires incrementing every credential version.");
      }
    }
  }
  const result = await database.collection(collections.universes).replaceOne({
    _id: current._id, schemaVersion: UNIVERSE_SCHEMA_VERSION, state: universeStates.active, writeFence: current.writeFence,
  }, next, { upsert: false });
  return result.matchedCount === 1 ? next : null;
}

export async function completeUniverseDeletion(database, universeId) {
  if (!isDomainId(universeId)) throw new TypeError("Invalid universe ID.");
  return database.collection(collections.universes).deleteOne({
    _id: universeId, schemaVersion: UNIVERSE_SCHEMA_VERSION, state: universeStates.deleting,
  });
}
