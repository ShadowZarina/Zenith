import { requireSession } from "../access/authorization.js";
import { nextCredentialVersion } from "../access/credentials.js";
import { sessionCookie } from "../access/session-service.js";
import { collections, UNIVERSE_SCHEMA_VERSION, universeStates, viewerAccessModes } from "../contracts/model.js";
import { completeUniverseDeletion } from "../db/universes.js";
import { successResponse } from "../http.js";
import { updateUniverse } from "./repository.js";

export async function markUniverseDeleting(database, request, universeId, onUniverseDeleted) {
  const { universe } = await updateUniverse(database,
    () => requireSession(database, request, { universeId, owner: true }),
    ({ universe }) => {
      const credentials = {};
      for (const purpose of ["owner", "viewer", "recovery"]) {
        const current = universe.credentials[purpose];
        credentials[purpose] = { ...current, verifier: null, version: nextCredentialVersion(current) };
      }
      return {
        candidate: {
          ...universe,
          viewerAccess: viewerAccessModes.off,
          credentials,
          sessions: [],
          state: universeStates.deleting,
          deletionStartedAt: new Date(),
        },
      };
    });
  if (onUniverseDeleted) {
    try {
      await onUniverseDeleted({ universeId: universe._id });
    } catch {
      console.error("Zenith universe deletion notification failed.");
    }
  }
  return successResponse({ state: universe.state }, {
    status: 202, headers: { "Set-Cookie": sessionCookie(request) },
  });
}

// A durable marker survives response loss and process restarts. Bound each pass
// and let the storage boundary recheck the exact ID and lifecycle on deletion.
export async function resumeDeletions(database) {
  const marked = await database.collection(collections.universes).find(
    { schemaVersion: UNIVERSE_SCHEMA_VERSION, state: universeStates.deleting },
    { projection: { _id: 1 }, limit: 25 },
  ).toArray();
  for (const { _id } of marked) {
    try {
      await completeUniverseDeletion(database, _id);
    } catch {
      console.error(JSON.stringify({ event: "deletion.item_failed", universeId: _id }));
    }
  }
}

export function startDeletionWorker(database) {
  let pending;
  function sweep() {
    pending ??= resumeDeletions(database)
      .catch(() => console.error("Zenith deletion cleanup will retry."))
      .finally(() => { pending = undefined; });
  }
  const timer = setInterval(sweep, 60_000);
  sweep();
  return async () => {
    clearInterval(timer);
    await pending;
  };
}
