import { MongoClient } from "mongodb";
import { ApiError } from "../contracts/errors.js";
import { ConfigurationError } from "../config.js";

const clientOptions = {
  connectTimeoutMS: 4000,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 10000,
  waitQueueTimeoutMS: 5000,
  maxPoolSize: 10,
  readPreference: "primary",
  writeConcern: { w: "majority" },
};

export function createDatabaseConnection(config, Client = MongoClient) {
  let client;
  let database;
  try {
    client = new Client(config.uri, clientOptions);
    database = client.db(config.name);
  } catch {
    throw new ConfigurationError("MongoDB configuration", "the driver rejected the connection settings");
  }

  let closing;
  let pendingPing;

  function getDatabase() {
    if (closing) throw new ApiError("DATABASE_UNAVAILABLE");
    return database;
  }

  function startSession() {
    if (closing) throw new ApiError("DATABASE_UNAVAILABLE");
    return client.startSession();
  }

  async function isReady() {
    if (closing) return false;
    if (!pendingPing) {
      pendingPing = (async () => {
        try {
          // A command implicitly connects or reconnects the driver's pool as needed.
          const result = await database.command({ ping: 1 });
          return !closing && result.ok === 1;
        } catch {
          return false;
        }
      })();
    }
    const ping = pendingPing;
    try {
      return await ping;
    } finally {
      if (pendingPing === ping) pendingPing = undefined;
    }
  }

  function close() {
    closing ??= Promise.resolve().then(() => client.close());
    return closing;
  }

  return { getDatabase, startSession, isReady, close };
}
