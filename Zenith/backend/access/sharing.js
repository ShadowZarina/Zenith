import { ApiError } from "../contracts/errors.js";
import { currentSessionGrants, roles } from "../contracts/model.js";
import { readJson, successResponse } from "../http.js";
import { updateUniverse } from "../universes/repository.js";
import { requireSession } from "./authorization.js";
import { hasFields, replaceViewerCredential } from "./credentials.js";

export async function changeViewerAccess(database, request, universeId) {
  const body = await readJson(request, 1024);
  if (!hasFields(body, "role", "action") || body.role !== roles.viewer
    || !["rotate", "revoke", "public"].includes(body.action)) throw new ApiError("INVALID_REQUEST");

  const { result } = await updateUniverse(database,
    () => requireSession(database, request, { universeId, owner: true }),
    ({ universe }) => {
      const { viewerAccess, credential, issuance } = replaceViewerCredential(universe.credentials.viewer, body.action);
      const candidate = {
        ...universe,
        viewerAccess,
        credentials: { ...universe.credentials, viewer: credential },
      };
      candidate.sessions = currentSessionGrants(candidate);
      return { candidate, result: { role: roles.viewer, action: body.action, viewerAccess, ...issuance } };
    });
  return successResponse(result);
}
