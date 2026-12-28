import { randomUUID } from "node:crypto";
import { requireSession } from "../access/authorization.js";
import { projectGalaxy, projectSystem } from "../contracts/model.js";
import { successResponse } from "../http.js";
import { updateUniverse } from "../universes/repository.js";
import { newSystem, readName } from "./create-system.js";

export async function createGalaxy(database, request, universeId) {
  const name = await readName(request);
  const { result } = await updateUniverse(database,
    () => requireSession(database, request, { universeId, owner: true }),
    ({ universe }) => {
      const now = new Date();
      const galaxy = { _id: randomUUID(), universeId, name, createdAt: now, updatedAt: now };
      const system = newSystem(galaxy, "General", true, now);
      return {
        candidate: { ...universe, galaxies: [...universe.galaxies, galaxy], systems: [...universe.systems, system] },
        result: { galaxy: projectGalaxy(galaxy), system: projectSystem(system) },
      };
    });
  return successResponse(result, { status: 201 });
}
