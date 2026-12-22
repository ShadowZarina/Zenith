import { ConfigurationError, readConfig } from "./config.js";
import { createDatabaseConnection } from "./db/client.js";
import { createRequestHandler, errorResponse, MAX_JSON_BYTES } from "./http.js";

export async function startServer(config = readConfig()) {
  const connection = createDatabaseConnection(config.database);
  let server;
  try {
    server = Bun.serve({
      hostname: config.hostname,
      port: config.port,
      development: false,
      maxRequestBodySize: MAX_JSON_BYTES,
      fetch: createRequestHandler({ isDatabaseReady: connection.isReady }),
      error: (error) => errorResponse(error),
    });
  } catch {
    await connection.close().catch(() => {});
    throw new ConfigurationError("HTTP listener", "the configured address could not be opened");
  }

  let stopping;
  function stop() {
    stopping ??= (async () => {
      try {
        await server.stop();
      } finally {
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
