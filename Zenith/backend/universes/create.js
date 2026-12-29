import { randomUUID } from "node:crypto";
import { ApiError } from "../contracts/errors.js";
import {
  permissionsForRole, projectUniverse, roles, UNIVERSE_SCHEMA_VERSION, universeStates, viewerAccessModes,
} from "../contracts/model.js";
import { insertUniverse } from "../db/universes.js";
import { successResponse } from "../http.js";
import { generateRoomCode, issueCredentials } from "../access/credentials.js";
import { issueSession, sessionCookie } from "../access/session-service.js";

export async function createUniverse(database, request, {
  creationAttemptId, name, recovery, viewerAccess = viewerAccessModes.key,
}) {
  const { record, issuance } = await issueCredentials(recovery, viewerAccess);
  const now = new Date();
  const { candidate, token } = issueSession({
    _id: randomUUID(), schemaVersion: UNIVERSE_SCHEMA_VERSION, ...record,
    creationAttemptId, name, state: universeStates.active, writeFence: 0,
    galaxies: [], systems: [], sessions: [], createdAt: now, updatedAt: now,
  }, roles.owner, now);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await insertUniverse(database, candidate);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error?.code !== 11000) throw new ApiError("DATABASE_UNAVAILABLE");
      // Only a confirmed room collision can be retried. A lost acknowledgement
      // may have committed the universe and its one-time credentials.
      if (error.keyPattern?.roomCode !== 1 || attempt === 2) throw new ApiError("CONFLICT");
      candidate.roomCode = generateRoomCode();
      continue;
    }
    return successResponse({
      universe: projectUniverse(candidate), role: roles.owner,
      permissions: permissionsForRole(roles.owner), credentials: issuance,
    }, { status: 201, headers: { "Set-Cookie": sessionCookie(request, token) } });
  }
}
