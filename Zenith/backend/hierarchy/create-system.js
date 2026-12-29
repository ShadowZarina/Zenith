import { randomUUID } from "node:crypto";
import { requireSession } from "../access/authorization.js";
import { hasFields } from "../access/credentials.js";
import { ApiError } from "../contracts/errors.js";
import { hierarchyUpdatedEvent, projectSystem, validateName } from "../contracts/model.js";
import { readJson, successResponse } from "../http.js";
import { updateUniverse } from "../universes/repository.js";

export async function readName(request) {
  const body = await readJson(request, 1024);
  if (!hasFields(body, "name")) throw new ApiError("INVALID_REQUEST");
  return validateName(body.name);
}

export function newSystem(galaxy, name, isDefault, now) {
  return {
    _id: randomUUID(), galaxyId: galaxy._id, universeId: galaxy.universeId, name, isDefault,
    revision: 0, stars: [], connections: [], createdAt: now, updatedAt: now,
  };
}

export async function createSystem(database, request, galaxyId, onHierarchyUpdated) {
  const name = await readName(request);
  const { result } = await updateUniverse(database,
    () => requireSession(database, request),
    ({ universe, session }) => {
      const galaxy = universe.galaxies.find((item) => item._id === galaxyId && item.universeId === universe._id);
      if (!galaxy) throw new ApiError("NOT_FOUND");
      if (session.role !== "owner") throw new ApiError("FORBIDDEN");
      const system = newSystem(galaxy, name, false, new Date());
      return {
        candidate: { ...universe, systems: [...universe.systems, system] },
        result: { system: projectSystem(system) },
      };
    });
  if (onHierarchyUpdated) {
    try {
      await onHierarchyUpdated(hierarchyUpdatedEvent(result.system.universeId));
    } catch {
      // Notification failure cannot undo an acknowledged write.
      console.error("Zenith hierarchy update notification failed.");
    }
  }
  return successResponse(result, { status: 201 });
}
