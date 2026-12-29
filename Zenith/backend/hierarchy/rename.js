import { requireSession } from "../access/authorization.js";
import { ApiError } from "../contracts/errors.js";
import {
  hierarchyUpdatedEvent, projectGalaxy, projectSystem, projectUniverse,
} from "../contracts/model.js";
import { commitUniverseMutation } from "../db/universes.js";
import { logDatabaseError, successResponse } from "../http.js";
import { readName } from "./create-system.js";

// Skip commitUniverseMutation when the trimmed name is unchanged so we never
// bump writeFence or emit hierarchy.updated for a no-op rename.
async function commitIfChanged(database, load, prepare) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await load();
    if (!snapshot) return { changed: false, result: null };
    const now = new Date();
    const { changed, candidate, result } = await prepare(snapshot, now);
    if (!changed) return { changed: false, result };
    let committed;
    try {
      committed = await commitUniverseMutation(database, snapshot.universe, candidate, now);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logDatabaseError("commitUniverseMutation", error);
      throw new ApiError("DATABASE_UNAVAILABLE");
    }
    if (committed) return { changed: true, result };
  }
  throw new ApiError("CONFLICT");
}

async function notifyHierarchyUpdated(onHierarchyUpdated, universeId) {
  if (!onHierarchyUpdated) return;
  try {
    await onHierarchyUpdated(hierarchyUpdatedEvent(universeId));
  } catch {
    // Notification failure cannot undo an acknowledged write.
    console.error("Zenith hierarchy update notification failed.");
  }
}

export async function renameUniverse(database, request, universeId, onHierarchyUpdated) {
  const name = await readName(request);
  const { changed, result } = await commitIfChanged(
    database,
    () => requireSession(database, request, { universeId, owner: true }),
    ({ universe }) => {
      if (universe.name === name) {
        return { changed: false, result: { universe: projectUniverse(universe) } };
      }
      const updated = { ...universe, name };
      return {
        changed: true,
        candidate: updated,
        result: { universe: projectUniverse(updated) },
      };
    },
  );
  if (changed) await notifyHierarchyUpdated(onHierarchyUpdated, universeId);
  return successResponse(result, { status: 200 });
}

export async function renameGalaxy(database, request, galaxyId, onHierarchyUpdated) {
  const name = await readName(request);
  const { changed, result } = await commitIfChanged(
    database,
    () => requireSession(database, request),
    ({ universe, session }, now) => {
      const index = universe.galaxies.findIndex((item) => item._id === galaxyId && item.universeId === universe._id);
      if (index === -1) throw new ApiError("NOT_FOUND");
      if (session.role !== "owner") throw new ApiError("FORBIDDEN");
      const galaxy = universe.galaxies[index];
      if (galaxy.name === name) {
        return { changed: false, result: { galaxy: projectGalaxy(galaxy) } };
      }
      const updatedGalaxy = { ...galaxy, name, updatedAt: now };
      const galaxies = universe.galaxies.map((item, i) => (i === index ? updatedGalaxy : item));
      return {
        changed: true,
        candidate: { ...universe, galaxies },
        result: { galaxy: projectGalaxy(updatedGalaxy) },
      };
    },
  );
  if (changed) await notifyHierarchyUpdated(onHierarchyUpdated, result.galaxy.universeId);
  return successResponse(result, { status: 200 });
}

export async function renameSystem(database, request, systemId, onHierarchyUpdated) {
  const name = await readName(request);
  const { changed, result } = await commitIfChanged(
    database,
    () => requireSession(database, request),
    ({ universe, session }, now) => {
      const index = universe.systems.findIndex((item) => item._id === systemId && item.universeId === universe._id);
      if (index === -1) throw new ApiError("NOT_FOUND");
      if (session.role !== "owner") throw new ApiError("FORBIDDEN");
      const system = universe.systems[index];
      if (system.name === name) {
        return { changed: false, result: { system: projectSystem(system) } };
      }
      // Preserve revision, stars, connections, counts, and isDefault untouched.
      const updatedSystem = { ...system, name, updatedAt: now };
      const systems = universe.systems.map((item, i) => (i === index ? updatedSystem : item));
      return {
        changed: true,
        candidate: { ...universe, systems },
        result: { system: projectSystem(updatedSystem) },
      };
    },
  );
  if (changed) await notifyHierarchyUpdated(onHierarchyUpdated, result.system.universeId);
  return successResponse(result, { status: 200 });
}
