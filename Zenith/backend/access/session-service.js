import { createHash, randomBytes, randomUUID } from "node:crypto";
import { ApiError } from "../contracts/errors.js";
import { currentSessionGrants, limits, roles, SESSION_TTL_MS, universeStates, viewerAccessModes } from "../contracts/model.js";
import { isValidSessionToken } from "./credentials.js";

export function sessionVerifier(token) {
  if (!isValidSessionToken(token)) return null;
  return createHash("sha256").update("session:" + token).digest("hex");
}

function rejectSessionLimit(universeId, role, field, activeCount, limit, prunedCount, reason) {
  console.warn(JSON.stringify({
    event: "session.limit_rejected",
    universeId,
    role,
    field,
    activeCount,
    limit,
    prunedCount,
  }));
  throw new ApiError("UNIVERSE_LIMIT", { field, limit, reason });
}

export function issueSession(universe, role, now = new Date()) {
  if (universe?.state !== universeStates.active || (role !== roles.owner && role !== roles.viewer)) {
    throw new ApiError("UNAUTHORIZED");
  }
  const credential = universe.credentials?.[role];
  if (!Number.isSafeInteger(credential?.version) || credential.version < 1) {
    throw new ApiError("UNAUTHORIZED");
  }
  const hasVerifier = typeof credential.verifier === "string" && credential.verifier.length > 0;
  if (role === roles.owner) {
    if (!hasVerifier) throw new ApiError("UNAUTHORIZED");
  } else if (universe.viewerAccess === viewerAccessModes.key) {
    if (!hasVerifier) throw new ApiError("UNAUTHORIZED");
  } else if (universe.viewerAccess !== viewerAccessModes.public) {
    throw new ApiError("UNAUTHORIZED");
  }

  const existingSessions = universe.sessions ?? [];
  const activeSessions = currentSessionGrants(universe, now);
  const prunedCount = existingSessions.length - activeSessions.length;
  const activeViewerCount = activeSessions.filter((item) => item.role === roles.viewer).length;

  // Enforce both caps explicitly before building a replacement aggregate.
  if (role === roles.viewer && activeViewerCount >= limits.viewerSessions) {
    rejectSessionLimit(
      universe._id, role, "viewerSessions", activeViewerCount,
      limits.viewerSessions, prunedCount, "viewer_limit_reached",
    );
  }
  if (activeSessions.length >= limits.sessions) {
    rejectSessionLimit(
      universe._id, role, "sessions", activeSessions.length,
      limits.sessions, prunedCount, "session_limit_reached",
    );
  }

  const token = randomBytes(32).toString("base64url");
  const grant = {
    _id: randomUUID(), tokenVerifier: sessionVerifier(token), universeId: universe._id,
    role, credentialVersion: credential.version, createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS), revokedAt: null,
  };
  return { candidate: { ...universe, sessions: [...activeSessions, grant] }, token };
}

export function readSessionVerifier(request) {
  let token;
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const cookie = part.trim();
    if (!cookie.startsWith("zenith_session=")) continue;
    if (token !== undefined) return null;
    token = cookie.slice("zenith_session=".length);
  }
  return sessionVerifier(token);
}

// Call after the mutation guard has checked the configured origin. The backend
// URL can be HTTP even when the browser reached an HTTPS reverse proxy.
export function sessionCookie(request, token = "") {
  if (token !== "" && !isValidSessionToken(token)) throw new TypeError("Invalid session token.");
  const local = request.headers.get("origin")?.startsWith("http://");
  const maxAge = token ? SESSION_TTL_MS / 1000 : 0;
  return `zenith_session=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${local ? "" : "; Secure"}`;
}
