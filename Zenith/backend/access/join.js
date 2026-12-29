import { ApiError } from "../contracts/errors.js";
import { permissionsForRole, projectUniverse, roles, viewerAccessModes } from "../contracts/model.js";
import { successResponse } from "../http.js";
import { findActiveRoom, updateUniverse } from "../universes/repository.js";
import { verifyAccessKey } from "./credentials.js";
import { issueSession, sessionCookie } from "./session-service.js";

export async function joinUniverse(database, request, { roomCode, role, key }) {
  const joined = await updateUniverse(database, async () => {
    const universe = await findActiveRoom(database, roomCode);
    if (role === roles.owner) {
      if (!verifyAccessKey(universe?.credentials, roles.owner, key)) throw new ApiError("UNAUTHORIZED");
    } else if (role === roles.viewer) {
      if (universe?.viewerAccess === viewerAccessModes.public) {
        if (key) throw new ApiError("UNAUTHORIZED");
      } else if (universe?.viewerAccess === viewerAccessModes.key) {
        if (!verifyAccessKey(universe?.credentials, roles.viewer, key)) throw new ApiError("UNAUTHORIZED");
      } else {
        throw new ApiError("UNAUTHORIZED");
      }
    } else {
      throw new ApiError("UNAUTHORIZED");
    }
    return { universe };
  }, ({ universe }) => {
    const { candidate, token } = issueSession(universe, role);
    return { candidate, result: token };
  });

  return successResponse({
    universe: projectUniverse(joined.universe), role, permissions: permissionsForRole(role),
  }, { headers: { "Set-Cookie": sessionCookie(request, joined.result) } });
}
