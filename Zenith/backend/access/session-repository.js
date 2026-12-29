import { ApiError } from "../contracts/errors.js";
import { collections, UNIVERSE_SCHEMA_VERSION, universeStates } from "../contracts/model.js";
import { logDatabaseError } from "../http.js";

export const METADATA_ONLY_PROJECTION = Object.freeze({ galaxies: 0, systems: 0 });
export const HIERARCHY_METADATA_PROJECTION = Object.freeze({
  "systems.stars": 0,
  "systems.connections": 0,
});

export async function findSessionUniverse(database, verifier, { projection } = {}) {
  if (typeof verifier !== "string" || !/^[a-f0-9]{64}$/.test(verifier)) return null;
  const filter = {
    schemaVersion: UNIVERSE_SCHEMA_VERSION,
    state: universeStates.active,
    "sessions.tokenVerifier": { $eq: verifier, $exists: true },
  };
  try {
    return await (projection
      ? database.collection(collections.universes).findOne(filter, { projection })
      : database.collection(collections.universes).findOne(filter));
  } catch (error) {
    logDatabaseError("findSessionUniverse", error);
    throw new ApiError("DATABASE_UNAVAILABLE");
  }
}
