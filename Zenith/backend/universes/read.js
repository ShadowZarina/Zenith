import { permissionsForRole, projectUniverse } from "../contracts/model.js";
import { projectHierarchy } from "../hierarchy/read-hierarchy.js";
import { successResponse } from "../http.js";
import { requireSession } from "../access/authorization.js";
import { HIERARCHY_METADATA_PROJECTION, METADATA_ONLY_PROJECTION } from "../access/session-repository.js";

function projectAccess(universe, session) {
  return { universe: projectUniverse(universe), role: session.role, permissions: permissionsForRole(session.role) };
}

export async function readCurrentSession(database, request) {
  const { universe, session } = await requireSession(database, request, { projection: METADATA_ONLY_PROJECTION });
  return successResponse(projectAccess(universe, session));
}

export async function readUniverse(database, request, universeId) {
  let { universe, session } = await requireSession(database, request, {
    universeId,
    projection: HIERARCHY_METADATA_PROJECTION,
  });
  const hasLegacyCounts = universe.systems.some(
    (system) => system.revision > 0 && (system.starCount === undefined || system.connectionCount === undefined),
  );
  if (hasLegacyCounts) {
    ({ universe, session } = await requireSession(database, request, { universeId }));
  }
  return successResponse({
    ...projectAccess(universe, session),
    ...projectHierarchy(universe),
  });
}
