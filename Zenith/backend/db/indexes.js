import { ConfigurationError, readConfig } from "../config.js";
import { collections } from "../contracts/model.js";
import { createDatabaseConnection } from "./client.js";

export async function initializeIndexes(database) {
  const universes = database.collection(collections.universes);
  await universes.createIndex({ roomCode: 1 }, { name: "unique_room_code", unique: true });
  await universes.createIndex({ creationAttemptId: 1 }, { name: "unique_creation_attempt", unique: true });
  await universes.createIndex({ state: 1 }, { name: "universe_state" });
  await universes.createIndex({ "sessions.tokenVerifier": 1 }, {
    name: "unique_universe_session_token",
    unique: true,
    partialFilterExpression: { "sessions.tokenVerifier": { $exists: true } },
  });
  // Expiry is enforced and pruned within the aggregate. A TTL index on embedded
  // expiry dates would delete the entire durable universe document.
}

if (import.meta.main) {
  let connection;
  try {
    const config = readConfig();
    connection = createDatabaseConnection(config.database);
    if (!(await connection.isReady())) throw new Error("Unavailable");
    await initializeIndexes(connection.getDatabase());
    console.log("Zenith indexes initialized.");
  } catch (error) {
    console.error(error instanceof ConfigurationError ? error.message : "Zenith index initialization failed.");
    process.exitCode = 1;
  } finally {
    try {
      await connection?.close();
    } catch {
      console.error("MongoDB connection shutdown failed.");
      process.exitCode = 1;
    }
  }
}
