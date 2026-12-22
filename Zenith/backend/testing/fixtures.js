import { randomBytes, randomUUID } from "node:crypto";
import { isTestDatabaseName, readTestDatabaseConfig } from "../config.js";
import { createDatabaseConnection } from "../db/client.js";
import { collections, SESSION_TTL_MS, universeStates } from "../contracts/model.js";
import { initializeIndexes } from "../db/indexes.js";

export function readIntegrationConfig(env = process.env) {
  if (env.ZENITH_RUN_DB_TESTS !== "1") {
    throw new Error("MongoDB integration is unavailable. Explicitly enable the isolated test target.");
  }
  return readTestDatabaseConfig(env);
}

export function createFixtureRecords(now = new Date()) {
  const fixtureRunId = `fixture-${randomUUID()}`;
  const universeId = `${fixtureRunId}-universe`;
  const galaxyId = `${fixtureRunId}-galaxy`;
  const systemId = `${fixtureRunId}-system`;
  const universe = {
    _id: universeId, fixtureRunId, roomCode: randomBytes(6).toString("hex").toUpperCase(),
    creationAttemptId: randomUUID(),
    name: "Fixture universe", state: universeStates.active, writeFence: 0,
    credentials: {
      // Sentinel verifiers are suitable only for record/authorization fixtures.
      owner: { verifier: randomBytes(32).toString("hex"), version: 1 },
      viewer: { verifier: randomBytes(32).toString("hex"), version: 1 },
      recovery: { kind: "code", verifier: randomBytes(32).toString("hex"), version: 1 },
    },
    createdAt: now, updatedAt: now,
  };
  const galaxy = { _id: galaxyId, fixtureRunId, universeId, name: "Fixture galaxy", createdAt: now, updatedAt: now };
  const system = {
    _id: systemId, fixtureRunId, universeId, galaxyId, name: "General", isDefault: true,
    revision: 0, stars: [], connections: [], createdAt: now, updatedAt: now,
  };
  const session = {
    _id: `${fixtureRunId}-session`, fixtureRunId, universeId, role: "owner", credentialVersion: 1,
    tokenVerifier: randomBytes(32).toString("hex"),
    createdAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS), revokedAt: null,
  };
  return { fixtureRunId, universe, galaxy, system, session };
}

export async function withTestFixtures(run, env = process.env) {
  const config = readIntegrationConfig(env);
  const connection = createDatabaseConnection(config);
  try {
    if (!(await connection.isReady())) throw new Error("Isolated MongoDB test database is unavailable.");
    const database = connection.getDatabase();
    if (database.databaseName !== config.name || !isTestDatabaseName(database.databaseName)) {
      throw new Error("Isolated MongoDB database target does not match configuration.");
    }
    await initializeIndexes(database);
    const fixture = createFixtureRecords();
    let ownsUniverse = false;
    try {
      await database.collection(collections.universes).insertOne(fixture.universe);
      ownsUniverse = true;
      await database.collection(collections.galaxies).insertOne(fixture.galaxy);
      await database.collection(collections.systems).insertOne(fixture.system);
      await database.collection(collections.sessions).insertOne(fixture.session);
      return await run({ database, fixture, connection });
    } finally {
      const identity = { _id: fixture.universe._id, fixtureRunId: fixture.fixtureRunId };
      // The insert acknowledgement can be lost after a successful write.
      if (!ownsUniverse) ownsUniverse = Boolean(await database.collection(collections.universes).findOne(identity));
      if (ownsUniverse) {
        // Include additional descendants created by a test under this unique universe.
        const scope = { universeId: fixture.universe._id };
        for (const name of [collections.sessions, collections.systems, collections.galaxies]) {
          await database.collection(name).deleteMany(scope);
        }
        await database.collection(collections.universes).deleteOne(identity);
      }
    }
  } finally {
    await connection.close();
  }
}
