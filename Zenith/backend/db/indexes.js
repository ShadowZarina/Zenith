import { ConfigurationError, readConfig } from "../config.js";
import { ApiError } from "../contracts/errors.js";
import { collections } from "../contracts/model.js";
import { createDatabaseConnection } from "./client.js";

// HTTP requests and WebSocket upgrades share the first successful index check.
export function createProductDatabase(getDatabase) {
  let indexesReady;
  return async function getProductDatabase() {
    const db = getDatabase();
    indexesReady ??= requireProductIndexes(db).catch((error) => {
      indexesReady = undefined;
      throw error;
    });
    await indexesReady;
    return db;
  };
}

// Index creation stays an explicit operator action. A missing or incompatible
// unique index would make idempotent creation and session lookup unsafe.
export async function requireProductIndexes(database) {
  let indexes;
  try {
    indexes = await database.collection(collections.universes).listIndexes().toArray();
  } catch {
    throw new ApiError("DATABASE_UNAVAILABLE");
  }
  const hasUnique = (field) => indexes.some((index) =>
    index.unique === true && index.key[field] === 1 && Object.keys(index.key).length === 1
    && !index.sparse && !index.partialFilterExpression && index.expireAfterSeconds === undefined);
  const hasState = indexes.some((index) =>
    index.name === "universe_state" && index.key?.state === 1 && Object.keys(index.key).length === 1
    && !index.unique && !index.sparse && !index.partialFilterExpression
    && index.expireAfterSeconds === undefined);
  const tokens = indexes.find((index) => index.name === "unique_universe_session_token");
  if (!hasUnique("roomCode") || !hasUnique("creationAttemptId") || !hasState
    || tokens?.unique !== true || tokens.key["sessions.tokenVerifier"] !== 1
    || Object.keys(tokens.key).length !== 1
    || tokens.partialFilterExpression?.["sessions.tokenVerifier"]?.$exists !== true
    || indexes.some((index) => index.expireAfterSeconds !== undefined)) {
    throw new ApiError("DATABASE_UNAVAILABLE");
  }
}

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
