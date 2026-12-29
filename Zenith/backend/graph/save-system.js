import { requireSession } from "../access/authorization.js";
import { ApiError } from "../contracts/errors.js";
import {
  MAX_UNIVERSE_CONTENT_BYTES, projectSystemSnapshot, systemUpdatedEvent,
} from "../contracts/model.js";
import { commitSystemGraphUpdate, measureSystemGraphBudget } from "../db/universes.js";
import { logDatabaseError, readJson, successResponse } from "../http.js";
import { prepareSave } from "./prepare-save.js";

export async function saveSystem(database, request, systemId, onSystemUpdated) {
  const body = await readJson(request);
  let committed;

  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await requireSession(database, request);
    const { universe, session } = snapshot;
    const { system, result } = prepareSave(snapshot, systemId, body);
    if (universe.writeFence === Number.MAX_SAFE_INTEGER) throw new ApiError("CONFLICT");

    const { oldSysBytes, newSysBytes, nextContentBytes } = measureSystemGraphBudget(universe, system, result);
    if (nextContentBytes > MAX_UNIVERSE_CONTENT_BYTES) {
      throw new ApiError("UNIVERSE_LIMIT", { field: "hierarchy", limit: MAX_UNIVERSE_CONTENT_BYTES });
    }
    // Equal-size or shrinking saves (e.g. star drags, deletes) stay lock-free;
    // any growth serializes on writeFence so concurrent saves cannot exceed
    // MAX_UNIVERSE_CONTENT_BYTES.
    const guardWriteFence = newSysBytes > oldSysBytes;

    let updated;
    try {
      updated = await commitSystemGraphUpdate(database, {
        universeId: universe._id,
        session,
        systemId: system._id,
        expectedRevision: result.revision - 1,
        stars: result.stars,
        connections: result.connections,
        expectedWriteFence: guardWriteFence ? universe.writeFence : undefined,
        now: result.updatedAt,
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logDatabaseError("commitSystemGraphUpdate", error);
      throw new ApiError("DATABASE_UNAVAILABLE");
    }
    if (updated) {
      committed = { universeId: universe._id, result };
      break;
    }
  }
  if (!committed) throw new ApiError("CONFLICT");

  if (onSystemUpdated) {
    try {
      await onSystemUpdated(systemUpdatedEvent(committed.universeId, systemId, committed.result.revision));
    } catch {
      // Notification failure cannot undo an acknowledged write.
      console.error("Zenith system update notification failed.");
    }
  }
  return successResponse(projectSystemSnapshot(committed.result));
}
