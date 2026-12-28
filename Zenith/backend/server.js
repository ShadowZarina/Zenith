import { ConfigurationError, readConfig } from "./config.js";
import { createDatabaseConnection } from "./db/client.js";
import { createApiHandler } from "./api.js";
import { errorResponse, MAX_JSON_BYTES } from "./http.js";
import { startDeletionWorker } from "./universes/deletion-service.js";

export async function startServer(config = readConfig()) {
  const connection = createDatabaseConnection(config.database);
  let server;
  try {
    const handle = createApiHandler({
      allowedOrigins: config.allowedOrigins,
      getDatabase: connection.getDatabase,
      isDatabaseReady: connection.isReady,
    });
    server = Bun.serve({
      hostname: config.hostname,
      port: config.port,
      development: false,
      maxRequestBodySize: MAX_JSON_BYTES,
      fetch: (request, server) => handle(request, server.requestIP(request)?.address),
      error: (error) => errorResponse(error),
    });
  } catch {
    await connection.close().catch(() => {});
    throw new ConfigurationError("HTTP listener", "the configured address could not be opened");
  }

  const stopCleanup = startDeletionWorker(connection.getDatabase());
  let stopping;
  function stop() {
    stopping ??= (async () => {
      try {
        await server.stop();
      } finally {
        await stopCleanup();
        await connection.close();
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
