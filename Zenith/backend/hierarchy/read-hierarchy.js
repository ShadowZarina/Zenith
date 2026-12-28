import { ApiError } from "../contracts/errors.js";
import { projectGalaxy, projectSystem } from "../contracts/model.js";

export function projectHierarchy(universe) {
  return {
    galaxies: universe.galaxies.map(projectGalaxy),
    systems: universe.systems.map((system) => ({
      ...projectSystem(system),
      revision: system.revision,
      starCount: system.starCount ?? system.stars?.length ?? 0,
      connectionCount: system.connectionCount ?? system.connections?.length ?? 0,
    })),
  };
}

export function requireSystem(universe, systemId) {
  const system = universe.systems.find((item) => item._id === systemId && item.universeId === universe._id);
  if (!system || !universe.galaxies.some((galaxy) => galaxy._id === system.galaxyId && galaxy.universeId === universe._id)) {
    throw new ApiError("NOT_FOUND");
  }
  return system;
}
