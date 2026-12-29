import { ApiError } from "../contracts/errors.js";
import { normalizeRoomCode, roles, validateName, viewerAccessModes } from "../contracts/model.js";
import { errorResponse, logServerError, readJson } from "../http.js";
import { hasFields, isRecoveryProof, isRecoverySetup, isValidAccessKey } from "./credentials.js";
import { createAccessLimiter } from "./rate-limit.js";

const maxAccessBytes = 4 * 1024;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateCreate(body) {
  const hasBase = hasFields(body, "creationAttemptId", "name", "recovery");
  const hasWithViewerAccess = hasFields(body, "creationAttemptId", "name", "recovery", "viewerAccess");
  if (!hasBase && !hasWithViewerAccess) throw new ApiError("INVALID_REQUEST");
  const { creationAttemptId, recovery } = body;
  if (typeof creationAttemptId !== "string" || !uuidV4.test(creationAttemptId)) {
    throw new ApiError("INVALID_REQUEST", { field: "creationAttemptId" });
  }
  const name = validateName(body.name);
  if (!isRecoverySetup(recovery)) throw new ApiError("INVALID_REQUEST", { field: "recovery" });
  const viewerAccess = hasWithViewerAccess ? body.viewerAccess : viewerAccessModes.key;
  if (viewerAccess !== viewerAccessModes.key && viewerAccess !== viewerAccessModes.public) {
    throw new ApiError("INVALID_REQUEST", { field: "viewerAccess" });
  }
  return { creationAttemptId: creationAttemptId.toLowerCase(), name, recovery, viewerAccess };
}

function validateJoin(body) {
  const hasKey = hasFields(body, "roomCode", "role", "key");
  const viewerWithoutKey = hasFields(body, "roomCode", "role") && body.role === roles.viewer;
  if (!hasKey && !viewerWithoutKey) throw new ApiError("INVALID_REQUEST");
  const roomCode = normalizeRoomCode(body.roomCode);
  const { role } = body;
  const key = hasKey && body.key !== undefined ? body.key : "";
  if (!roomCode || (role !== roles.owner && role !== roles.viewer)) {
    throw new ApiError("UNAUTHORIZED");
  }
  if (role === roles.owner) {
    if (!isValidAccessKey(key)) throw new ApiError("UNAUTHORIZED");
  } else if (key !== "" && !isValidAccessKey(key)) {
    throw new ApiError("UNAUTHORIZED");
  }
  return { roomCode, role, key };
}

function validateRecovery(body) {
  if (!hasFields(body, "roomCode", "recovery", "newRecovery")) throw new ApiError("INVALID_REQUEST");
  const roomCode = normalizeRoomCode(body.roomCode);
  const { recovery, newRecovery } = body;
  if (!roomCode || !isRecoveryProof(recovery)) throw new ApiError("UNAUTHORIZED");
  if (!isRecoverySetup(newRecovery)) throw new ApiError("INVALID_REQUEST", { field: "newRecovery" });
  return { roomCode, recovery, newRecovery };
}

// Construct once per backend process with readConfig().allowedOrigins.
export function createRequestSecurity({ allowedOrigins, limiter = createAccessLimiter() }) {
  const origins = new Set(allowedOrigins);

  function requireMutation(request) {
    if (!origins.has(request.headers.get("origin")) || request.headers.get("x-zenith-request") !== "1") {
      throw new ApiError("FORBIDDEN");
    }
  }

  function requireBodylessMutation(request) {
    requireMutation(request);
    const length = request.headers.get("content-length");
    if (request.body !== null || (length !== null && length !== "0")) {
      throw new ApiError("INVALID_REQUEST");
    }
  }

  async function protect(request, address, operation, handler, validate, checkLimit) {
    try {
      requireMutation(request);
      // Validate input shape before reserving limiter buckets so malformed room
      // codes or credentials never consume capacity. Inside the limiter, room
      // codes are keyed with a per-process HMAC secret prior to any DB lookup,
      // preventing DB-flood DoS and room-existence oracles.
      const input = validate(await readJson(request, maxAccessBytes));
      const retryAfter = checkLimit(address, input.roomCode);
      if (retryAfter) {
        console.warn(JSON.stringify({ event: "access.rate_limited", operation, retryAfter }));
        return errorResponse(new ApiError("RATE_LIMITED"), { "Retry-After": String(retryAfter) });
      }
      return await handler(input);
    } catch (error) {
      // A failed exchange has the same public response even if a downstream
      // verifier supplied details about the room or credential.
      if (error instanceof ApiError && error.code === "UNAUTHORIZED") {
        return errorResponse(new ApiError("UNAUTHORIZED"));
      }
      return errorResponse(logServerError(request.method, error));
    }
  }

  return {
    requireMutation,
    requireBodylessMutation,
    create(request, address, handler) {
      return protect(request, address, "create", handler, validateCreate, limiter.checkCreate);
    },
    join(request, address, handler) {
      return protect(request, address, "join", handler, validateJoin, limiter.checkJoin);
    },
    recover(request, address, handler) {
      return protect(request, address, "recover", handler, validateRecovery, limiter.checkRecovery);
    },
  };
}
