import { ConfigurationError, readConfig } from "../config.js";
import { collections } from "../contracts/model.js";
import { createDatabaseConnection } from "./client.js";

export async function initializeIndexes(database) {
  const universes = database.collection(collections.universes);
  await universes.createIndex({ roomCode: 1 }, { name: "unique_room_code", unique: true });
  await universes.createIndex({ creationAttemptId: 1 }, { name: "unique_creation_attempt", unique: true });
  await universes.createIndex({ state: 1 }, { name: "universe_state" });

  await database.collection(collections.galaxies).createIndex({ universeId: 1 }, { name: "galaxy_universe" });

  const systems = database.collection(collections.systems);
  await systems.createIndex({ universeId: 1, galaxyId: 1 }, { name: "system_hierarchy" });
  await systems.createIndex({ universeId: 1, galaxyId: 1, isDefault: 1 }, {
    name: "unique_default_system",
    unique: true,
    partialFilterExpression: { isDefault: true },
  });

  const sessions = database.collection(collections.sessions);
  await sessions.createIndex({ tokenVerifier: 1 }, { name: "unique_session_token", unique: true });
  await sessions.createIndex({ universeId: 1, role: 1 }, { name: "session_universe_role" });
  await sessions.createIndex({ expiresAt: 1 }, { name: "session_expiry", expireAfterSeconds: 0 });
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
