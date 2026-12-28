import { permissionsForRole, projectUniverse, roles } from "../contracts/model.js";
import { successResponse } from "../http.js";
import { recoverOwner } from "./recovery-service.js";
import { sessionCookie } from "./session-service.js";

export async function recoverUniverse(database, request, input) {
  const { universe, result } = await recoverOwner(database, input);
  return successResponse({
    universe: projectUniverse(universe), role: roles.owner,
    permissions: permissionsForRole(roles.owner), credentials: result.issuance,
  }, { headers: { "Set-Cookie": sessionCookie(request, result.token) } });
}
