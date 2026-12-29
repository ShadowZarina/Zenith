import { ApiError } from "./contracts/errors.js";
import { isDomainId } from "./contracts/model.js";
import { createRequestHandler, errorResponse } from "./http.js";
import { createProductDatabase } from "./db/indexes.js";
import { createRequestSecurity } from "./access/request-security.js";
import { joinUniverse } from "./access/join.js";
import { logoutSession } from "./access/logout.js";
import { recoverUniverse } from "./access/recover.js";
import { changeViewerAccess } from "./access/sharing.js";
import { markUniverseDeleting } from "./universes/deletion-service.js";
import { createUniverse } from "./universes/create.js";
import { readCurrentSession, readUniverse } from "./universes/read.js";
import { createGalaxy } from "./hierarchy/create-galaxy.js";
import { createSystem } from "./hierarchy/create-system.js";
import { renameGalaxy, renameSystem, renameUniverse } from "./hierarchy/rename.js";
import { readSystem } from "./graph/read-system.js";
import { saveSystem } from "./graph/save-system.js";

function methodNotAllowed(allow) {
  return errorResponse(new ApiError("METHOD_NOT_ALLOWED"), { Allow: allow });
}

export function createApiHandler({
  allowedOrigins,
  isDatabaseReady,
  getDatabase,
  getProductDatabase: database = createProductDatabase(getDatabase),
  onSystemUpdated,
  onHierarchyUpdated,
  onSessionClosed,
  onAccessChanged,
  onUniverseDeleted,
}) {
  const security = createRequestSecurity({ allowedOrigins });

  async function handleProductRequest(request, pathname, peerAddress) {
    const { method } = request;
    if (pathname === "/api/universes") {
      if (method !== "POST") return methodNotAllowed("POST");
      return security.create(request, peerAddress, async (input) => createUniverse(await database(), request, input));
    }
    if (pathname === "/api/universes/recovery") {
      if (method !== "POST") return methodNotAllowed("POST");
      return security.recover(request, peerAddress, async (input) => recoverUniverse(await database(), request, input, onAccessChanged));
    }
    if (pathname === "/api/sessions") {
      if (method !== "POST") return methodNotAllowed("POST");
      return security.join(request, peerAddress, async (input) => joinUniverse(await database(), request, input));
    }
    if (pathname === "/api/sessions/current") {
      if (method === "GET") return readCurrentSession(await database(), request);
      if (method !== "DELETE") return methodNotAllowed("GET, DELETE");
      security.requireBodylessMutation(request);
      return logoutSession(await database(), request, onSessionClosed);
    }

    const galaxy = /^\/api\/universes\/([^/]+)\/galaxies$/.exec(pathname);
    if (galaxy && isDomainId(galaxy[1])) {
      if (method !== "POST") return methodNotAllowed("POST");
      security.requireMutation(request);
      return createGalaxy(await database(), request, galaxy[1], onHierarchyUpdated);
    }
    const system = /^\/api\/galaxies\/([^/]+)\/systems$/.exec(pathname);
    if (system && isDomainId(system[1])) {
      if (method !== "POST") return methodNotAllowed("POST");
      security.requireMutation(request);
      return createSystem(await database(), request, system[1], onHierarchyUpdated);
    }
    const galaxyItem = /^\/api\/galaxies\/([^/]+)$/.exec(pathname);
    if (galaxyItem && isDomainId(galaxyItem[1])) {
      if (method !== "PATCH") return methodNotAllowed("PATCH");
      security.requireMutation(request);
      return renameGalaxy(await database(), request, galaxyItem[1], onHierarchyUpdated);
    }
    const snapshot = /^\/api\/systems\/([^/]+)$/.exec(pathname);
    if (snapshot && isDomainId(snapshot[1])) {
      if (method === "GET") return readSystem(await database(), request, snapshot[1]);
      if (method !== "PATCH") return methodNotAllowed("GET, PATCH");
      security.requireMutation(request);
      return renameSystem(await database(), request, snapshot[1], onHierarchyUpdated);
    }
    const graph = /^\/api\/systems\/([^/]+)\/graph$/.exec(pathname);
    if (graph && isDomainId(graph[1])) {
      if (method !== "PUT") return methodNotAllowed("PUT");
      security.requireMutation(request);
      return saveSystem(await database(), request, graph[1], onSystemUpdated);
    }
    const sharing = /^\/api\/universes\/([^/]+)\/keys\/rotate$/.exec(pathname);
    if (sharing && isDomainId(sharing[1])) {
      if (method !== "POST") return methodNotAllowed("POST");
      security.requireMutation(request);
      return changeViewerAccess(await database(), request, sharing[1], onAccessChanged);
    }
    const match = /^\/api\/universes\/([^/]+)$/.exec(pathname);
    if (match && isDomainId(match[1])) {
      if (method === "GET") return readUniverse(await database(), request, match[1]);
      if (method === "PATCH") {
        security.requireMutation(request);
        return renameUniverse(await database(), request, match[1], onHierarchyUpdated);
      }
      if (method !== "DELETE") return methodNotAllowed("GET, PATCH, DELETE");
      security.requireBodylessMutation(request);
      return markUniverseDeleting(await database(), request, match[1], onUniverseDeleted);
    }
    throw new ApiError("NOT_FOUND");
  }

  return createRequestHandler({ isDatabaseReady, handleProductRequest });
}
