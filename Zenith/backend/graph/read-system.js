import { requireSession } from "../access/authorization.js";
import { projectSystemSnapshot } from "../contracts/model.js";
import { requireSystem } from "../hierarchy/read-hierarchy.js";
import { successResponse } from "../http.js";

export async function readSystem(database, request, systemId) {
  const { universe } = await requireSession(database, request);
  return successResponse(projectSystemSnapshot(requireSystem(universe, systemId)));
}
