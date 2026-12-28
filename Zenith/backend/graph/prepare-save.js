import { ApiError } from "../contracts/errors.js";
import { roles } from "../contracts/model.js";
import { requireSystem } from "../hierarchy/read-hierarchy.js";
import { validateGraphSave } from "./validate.js";

export function prepareSave({ universe, session }, systemId, body) {
  const system = requireSystem(universe, systemId);
  if (session.role !== roles.owner) throw new ApiError("FORBIDDEN");
  const { expectedRevision, stars, connections } = validateGraphSave(body, {
    universeId: universe._id, galaxyId: system.galaxyId, systemId: system._id,
  });
  if (system.revision !== expectedRevision) {
    throw new ApiError("REVISION_CONFLICT", { currentRevision: system.revision });
  }
  const updated = {
    ...system,
    revision: expectedRevision + 1,
    stars,
    connections,
    starCount: stars.length,
    connectionCount: connections.length,
    updatedAt: new Date(),
  };
  return {
    candidate: { ...universe, systems: universe.systems.map((item) => item === system ? updated : item) },
    system,
    result: updated,
  };
}
