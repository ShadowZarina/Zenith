import { randomUUID } from "node:crypto";
import { requireSession } from "../access/authorization.js";
import { METADATA_ONLY_PROJECTION } from "../access/session-repository.js";
import { ApiError } from "../contracts/errors.js";
import { createProductDatabase } from "../db/indexes.js";
import { errorResponse, logServerError } from "../http.js";
import { WS_RETRY_AFTER_SEC } from "./constants.js";

function hasQueryString(request) {
  const url = new URL(request.url);
  if (url.search !== "") return true;
  const withoutFragment = request.url.split("#", 1)[0];
  return withoutFragment.includes("?");
}

export function createUpgradeHandler({
  allowedOrigins,
  getDatabase,
  getProductDatabase = createProductDatabase(getDatabase),
  isDatabaseReady = () => true,
  registry,
}) {
  const origins = new Set(allowedOrigins);

  return async function upgrade(request, server) {
    try {
      if (request.method !== "GET") {
        return errorResponse(new ApiError("METHOD_NOT_ALLOWED"), { Allow: "GET" });
      }
      if (hasQueryString(request)) {
        return errorResponse(new ApiError("INVALID_REQUEST"));
      }
      const origin = request.headers.get("origin");
      if (!origin || !origins.has(origin)) {
        return errorResponse(new ApiError("FORBIDDEN"));
      }
      const upgradeHeader = request.headers.get("upgrade");
      const connection = request.headers.get("connection");
      if (upgradeHeader?.toLowerCase() !== "websocket"
        || !connection?.split(",").some((token) => token.trim().toLowerCase() === "upgrade")) {
        return errorResponse(new ApiError("INVALID_REQUEST"));
      }
      if (!(await isDatabaseReady())) {
        return errorResponse(new ApiError("DATABASE_UNAVAILABLE"));
      }

      const { universe, session } = await requireSession(await getProductDatabase(), request, {
        projection: METADATA_ONLY_PROJECTION,
      });

      if (!registry.canAccept(universe._id, session._id)) {
        return errorResponse(new ApiError("RATE_LIMITED"), { "Retry-After": String(WS_RETRY_AFTER_SEC) });
      }

      const data = {
        socketId: randomUUID(),
        universeId: universe._id,
        sessionId: session._id,
        role: session.role,
        credentialVersion: session.credentialVersion,
        expiresAt: new Date(session.expiresAt.getTime()),
        subscribedSystemId: null,
      };

      const upgraded = server?.upgrade?.(request, { data });
      if (!upgraded) {
        return errorResponse(new ApiError("INVALID_REQUEST"));
      }
      return undefined;
    } catch (error) {
      return errorResponse(logServerError(request.method, error));
    }
  };
}
