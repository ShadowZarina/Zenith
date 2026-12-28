import { ApiError } from "../contracts/errors.js";
import { findCurrentSession, roles } from "../contracts/model.js";
import { findSessionUniverse } from "./session-repository.js";
import { readSessionVerifier } from "./session-service.js";

export async function findSession(database, request, now, { projection } = {}) {
  const verifier = readSessionVerifier(request);
  if (!verifier) return null;
  const universe = await findSessionUniverse(database, verifier, { projection });
  const session = findCurrentSession(universe, verifier, now);
  return session ? { universe, session } : null;
}

export async function requireSession(database, request, { universeId, owner = false, now, projection } = {}) {
  const access = await findSession(database, request, now, { projection });
  if (!access) throw new ApiError("UNAUTHORIZED");
  if (universeId !== undefined && access.universe._id !== universeId) throw new ApiError("NOT_FOUND");
  if (owner && access.session.role !== roles.owner) throw new ApiError("FORBIDDEN");
  return access;
}
