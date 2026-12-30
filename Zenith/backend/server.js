import { ConfigurationError, readConfig } from "./config.js";
import { createDatabaseConnection } from "./db/client.js";
import { createProductDatabase } from "./db/indexes.js";
import { createApiHandler } from "./api.js";
import { errorResponse, logServerError, MAX_JSON_BYTES } from "./http.js";
import { WS_CLOSE_CODES, WS_CLOSE_REASONS } from "./live/constants.js";
import { createLiveHub } from "./live/hub.js";
import { createStaticHandler } from "./static.js";
import { startDeletionWorker } from "./universes/deletion-service.js";

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export async function withShutdownTimeout(promise, timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Shutdown step timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve(promise), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function startServer(config = readConfig(), { shutdownTimeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS } = {}) {
  const serveStatic = config.staticDir ? createStaticHandler(config.staticDir) : null;
  const connection = createDatabaseConnection(config.database);
  const getProductDatabase = createProductDatabase(connection.getDatabase);
  const liveHub = createLiveHub({
    allowedOrigins: config.allowedOrigins,
    getDatabase: connection.getDatabase,
    getProductDatabase,
    isDatabaseReady: connection.isReady,
  });
  let server;
  try {
    const handle = createApiHandler({
      allowedOrigins: config.allowedOrigins,
      getProductDatabase,
      isDatabaseReady: connection.isReady,
      onSystemUpdated: (event) => liveHub.onSystemUpdated(event),
      onHierarchyUpdated: (event) => liveHub.onHierarchyUpdated(event),
      onSessionClosed: ({ sessionId }) => {
        try {
          liveHub.closeSession(sessionId);
        } catch {
          console.error("Zenith session close notification failed.");
        }
      },
      onAccessChanged: (event) => {
        try {
          if (event.type === "viewer_access") {
            liveHub.closeViewerSessions(event.universeId);
          } else if (event.type === "recovery") {
            liveHub.closeOwnerSessionsBelowVersion(event.universeId, event.minCredentialVersion);
          }
        } catch {
          console.error("Zenith access change notification failed.");
        }
      },
      onUniverseDeleted: ({ universeId }) => {
        try {
          liveHub.closeUniverse(
            universeId,
            WS_CLOSE_CODES.UNIVERSE_DELETED,
            WS_CLOSE_REASONS.UNIVERSE_DELETED,
          );
        } catch {
          console.error("Zenith universe deletion notification failed.");
        }
      },
    });
    server = Bun.serve({
      hostname: config.hostname,
      port: config.port,
      development: false,
      maxRequestBodySize: MAX_JSON_BYTES,
      websocket: liveHub.websocket,
      fetch: async (request, server) => {
        let pathname;
        try {
          ({ pathname } = new URL(request.url));
        } catch (error) {
          return errorResponse(logServerError(request.method, error));
        }
        if (pathname === "/api/live") {
          try {
            return await liveHub.upgrade(request, server);
          } catch (error) {
            return errorResponse(logServerError(request.method, error));
          }
        }
        if (serveStatic && !isApiPath(pathname)) {
          try {
            return serveStatic(request);
          } catch (error) {
            return errorResponse(logServerError(request.method, error));
          }
        }
        return handle(request, server.requestIP(request)?.address);
      },
      error: (error) => errorResponse(error),
    });
  } catch {
    await connection.close().catch(() => {});
    throw new ConfigurationError("HTTP listener", "the configured address could not be opened");
  }

  const stopCleanup = startDeletionWorker(connection.getDatabase());
  const stopExpirySweep = liveHub.startExpirySweep();
  let stopping;
  function stop() {
    stopping ??= (async () => {
      try {
        stopExpirySweep();
        liveHub.closeAll();
        await withShutdownTimeout(server.stop(), shutdownTimeoutMs);
      } finally {
        try {
          await withShutdownTimeout(stopCleanup(), shutdownTimeoutMs);
        } finally {
          await withShutdownTimeout(connection.close(), shutdownTimeoutMs);
        }
      }
    })();
    return stopping;
  }
  return { server, connection, stop };
}

if (import.meta.main) {
  try {
    const { stop } = await startServer();
    console.log("Zenith API listening. Check /api/health for database readiness.");
    const shutdown = () => {
      stop().catch(() => {
        console.error("Zenith API shutdown failed.");
        process.exitCode = 1;
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    console.error(error instanceof ConfigurationError ? error.message : "Zenith API startup failed.");
    process.exitCode = 1;
  }
}
