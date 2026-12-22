import { expect, test } from "bun:test";
import { createDatabaseConnection } from "./client.js";

const config = { uri: "mongodb://fixture.invalid", name: "zenith_test_local" };

test("one client uses the named database, shares pending checks and can recover", async () => {
  let clients = 0;
  let pings = 0;
  let closes = 0;
  let available = false;
  const database = {
    async command(command) {
      expect(command).toEqual({ ping: 1 });
      pings++;
      if (!available) throw new Error("private connection failure");
      return { ok: 1 };
    },
  };
  class FakeClient {
    constructor(uri, options) {
      clients++;
      expect(uri).toBe(config.uri);
      expect(options.serverSelectionTimeoutMS).toBeGreaterThan(0);
      expect(options.writeConcern).toEqual({ w: "majority" });
    }
    db(name) { expect(name).toBe(config.name); return database; }
    startSession() { return "database-session"; }
    async close() { closes++; }
  }
  const connection = createDatabaseConnection(config, FakeClient);
  expect(connection.getDatabase()).toBe(database);
  expect(connection.startSession()).toBe("database-session");
  expect(await Promise.all([connection.isReady(), connection.isReady()])).toEqual([false, false]);
  expect(pings).toBe(1);
  available = true;
  expect(await connection.isReady()).toBe(true);
  expect(clients).toBe(1);
  expect(pings).toBe(2);
  await Promise.all([connection.close(), connection.close()]);
  expect(closes).toBe(1);
  expect(await connection.isReady()).toBe(false);
  expect(() => connection.getDatabase()).toThrow();
});

test("invalid driver configuration emits a sanitized exception", () => {
  class RejectingClient { constructor() { throw new Error("secret connection string"); } }
  try {
    createDatabaseConnection(config, RejectingClient);
    throw new Error("Should have rejected configuration");
  } catch (error) {
    expect(error.name).toBe("ConfigurationError");
    expect(error.message).not.toContain("secret connection string");
  }
});
