import { BSON } from "mongodb";
import { ApiError } from "../contracts/errors.js";
import {
  collections, isDomainId, isRevision, limits, MAX_UNIVERSE_CONTENT_BYTES,
  MAX_UNIVERSE_METADATA_BYTES, normalizeRoomCode, roles, UNIVERSE_SCHEMA_VERSION, universeStates, viewerAccessModes,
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
    || !isRevision(record.writeFence) || !Object.values(universeStates).includes(record.state)
    || !Object.values(viewerAccessModes).includes(record.viewerAccess)) {
    throw new TypeError("Expected a versioned universe aggregate.");
  }
  const galaxyIds = recordIds(record.galaxies, "galaxies");
  recordIds(record.systems, "systems");
  if (Array.isArray(record.sessions) && record.sessions.length > limits.sessions) {
    console.warn(JSON.stringify({
      event: "session.limit_rejected",
      universeId: record._id,
      role: null,
      field: "sessions",
      activeCount: record.sessions.length,
      limit: limits.sessions,
      prunedCount: 0,
    }));
    throw new ApiError("UNIVERSE_LIMIT", {
      field: "sessions",
      limit: limits.sessions,
      reason: "session_limit_reached",
    });
  }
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
    if (system.starCount !== undefined
      && (!Number.isSafeInteger(system.starCount) || system.starCount !== system.stars.length)) {
      throw new TypeError("Invalid star system in universe aggregate.");
    }
    if (system.connectionCount !== undefined
      && (!Number.isSafeInteger(system.connectionCount) || system.connectionCount !== system.connections.length)) {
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
    console.warn(JSON.stringify({
      event: "session.limit_rejected",
      universeId: record._id,
      role: roles.viewer,
      field: "viewerSessions",
      activeCount: viewerCount,
      limit: limits.viewerSessions,
      prunedCount: 0,
    }));
    throw new ApiError("UNIVERSE_LIMIT", {
      field: "viewerSessions",
      limit: limits.viewerSessions,
      reason: "viewer_limit_reached",
    });
  }

  const viewerVerifier = record.credentials?.viewer?.verifier;
  if (record.viewerAccess === viewerAccessModes.key) {
    if (typeof viewerVerifier !== "string" || !/^[a-f0-9]{64}$/.test(viewerVerifier)) {
      throw new TypeError("Key viewer access requires a SHA-256 verifier.");
    }
  } else if (viewerVerifier !== null) {
    throw new TypeError("Public or disabled viewer access requires a null verifier.");
  }

  if (record.state === universeStates.deleting) {
    const { deletionStartedAt, credentials } = record;
    if (!(deletionStartedAt instanceof Date) || !Number.isFinite(deletionStartedAt.getTime())
      || record.sessions.length !== 0
      || record.viewerAccess !== viewerAccessModes.off
      || ["owner", "viewer", "recovery"].some((key) => credentials?.[key]?.verifier !== null)) {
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

export function measureSystemGraphBudget(universe, currentSystem, updatedSystem) {
  const oldSysBytes = BSON.calculateObjectSize(currentSystem);
  const newSysBytes = BSON.calculateObjectSize(updatedSystem);
  const currentContentBytes = BSON.calculateObjectSize({
    galaxies: universe.galaxies,
    systems: universe.systems,
  });
  // Replacing an array element in place keeps its BSON index framing unchanged.
  const nextContentBytes = currentContentBytes + (newSysBytes - oldSysBytes);
  return { oldSysBytes, newSysBytes, nextContentBytes };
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

// Targeted single-system update avoids rewriting the entire universe aggregate
// and avoids spurious conflicts from unrelated joins, logouts, or other systems.
// Still increments writeFence so concurrent full-document replaceOne mutations
// detect the graph write and retry instead of clobbering it.
export async function commitSystemGraphUpdate(
  database,
  { universeId, session, systemId, expectedRevision, stars, connections, expectedWriteFence, now = new Date() },
) {
  if (!isDomainId(universeId) || !isDomainId(systemId) || !isRevision(expectedRevision)
    || expectedRevision === Number.MAX_SAFE_INTEGER
    || !Array.isArray(stars) || !Array.isArray(connections)) {
    throw new TypeError("Invalid system graph update.");
  }
  if (!session || !isDomainId(session._id) || session.universeId !== universeId
    || session.role !== roles.owner
    || typeof session.tokenVerifier !== "string" || !/^[a-f0-9]{64}$/.test(session.tokenVerifier)
    || !Number.isSafeInteger(session.credentialVersion) || session.credentialVersion < 1) {
    throw new TypeError("Expected an authorized owner session.");
  }
  if (expectedWriteFence !== undefined && (!isRevision(expectedWriteFence) || expectedWriteFence === Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("Invalid write fence.");
  }

  const filter = {
    _id: universeId,
    schemaVersion: UNIVERSE_SCHEMA_VERSION,
    state: universeStates.active,
    writeFence: expectedWriteFence === undefined ? { $lt: Number.MAX_SAFE_INTEGER } : expectedWriteFence,
    "credentials.owner.version": session.credentialVersion,
    sessions: {
      $elemMatch: {
        _id: session._id,
        tokenVerifier: session.tokenVerifier,
        role: roles.owner,
        credentialVersion: session.credentialVersion,
        revokedAt: null,
        expiresAt: { $gt: now },
      },
    },
    systems: {
      $elemMatch: {
        _id: systemId,
        universeId,
        revision: expectedRevision,
      },
    },
  };

  const result = await database.collection(collections.universes).updateOne(
    filter,
    {
      $set: {
        "systems.$[sys].stars": stars,
        "systems.$[sys].connections": connections,
        "systems.$[sys].starCount": stars.length,
        "systems.$[sys].connectionCount": connections.length,
        "systems.$[sys].revision": expectedRevision + 1,
        "systems.$[sys].updatedAt": now,
        updatedAt: now,
      },
      $inc: { writeFence: 1 },
    },
    {
      arrayFilters: [{ "sys._id": systemId, "sys.universeId": universeId, "sys.revision": expectedRevision }],
      upsert: false,
    },
  );
  return result.matchedCount === 1;
}

export async function completeUniverseDeletion(database, universeId) {
  if (!isDomainId(universeId)) throw new TypeError("Invalid universe ID.");
  return database.collection(collections.universes).deleteOne({
    _id: universeId, schemaVersion: UNIVERSE_SCHEMA_VERSION, state: universeStates.deleting,
  });
}
