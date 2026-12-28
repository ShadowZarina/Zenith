import { ConfigurationError, readConfig } from "./config.js";
import { createDatabaseConnection } from "./db/client.js";
import { createApiHandler } from "./api.js";
import { errorResponse, MAX_JSON_BYTES } from "./http.js";
import { startDeletionWorker } from "./universes/deletion-service.js";

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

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
