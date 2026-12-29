import { ApiError } from "../contracts/errors.js";
import { collections, normalizeRoomCode, UNIVERSE_SCHEMA_VERSION, universeStates } from "../contracts/model.js";
import { commitUniverseMutation } from "../db/universes.js";
import { logDatabaseError } from "../http.js";

export async function findActiveRoom(database, roomCode, { projection } = {}) {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) return null;
  const filter = {
    schemaVersion: UNIVERSE_SCHEMA_VERSION, state: universeStates.active, roomCode: normalized,
  };
  try {
    return await (projection
      ? database.collection(collections.universes).findOne(filter, { projection })
      : database.collection(collections.universes).findOne(filter));
  } catch (error) {
    logDatabaseError("findActiveRoom", error);
    throw new ApiError("DATABASE_UNAVAILABLE");
  }
}

// Only a confirmed fence miss is retryable. The loader must authorize each
// fresh snapshot. A lost acknowledgement may mean the write already committed.
export async function updateUniverse(database, load, prepare) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await load();
    if (!snapshot) return null;
    const { candidate, result } = await prepare(snapshot);
    let committed;
    try {
      committed = await commitUniverseMutation(database, snapshot.universe, candidate);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logDatabaseError("commitUniverseMutation", error);
      throw new ApiError("DATABASE_UNAVAILABLE");
    }
    if (committed) return { universe: committed, result };
  }
  throw new ApiError("CONFLICT");
}
