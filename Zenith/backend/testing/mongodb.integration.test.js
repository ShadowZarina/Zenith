import { expect, test } from "bun:test";
import { collections } from "../contracts/model.js";
import { initializeIndexes } from "../db/indexes.js";
import { withTestFixtures } from "./fixtures.js";

const disabled = process.env.ZENITH_RUN_DB_TESTS !== "1";

test.skipIf(disabled)("isolated MongoDB ping, index setup and fixture cleanup (requires explicit test target)", async () => {
  await withTestFixtures(async ({ database, connection, fixture }) => {
    expect(await connection.isReady()).toBe(true);
    await initializeIndexes(database);
    const universeIndexes = await database.collection(collections.universes).listIndexes().toArray();
    const sessionIndexes = await database.collection(collections.sessions).listIndexes().toArray();
    expect(universeIndexes.find((index) => index.name === "unique_room_code")?.unique).toBe(true);
    expect(sessionIndexes.find((index) => index.name === "session_expiry")?.expireAfterSeconds).toBe(0);
    expect(await database.collection(collections.systems).findOne({ _id: fixture.system._id })).toMatchObject({ revision: 0, stars: [], connections: [] });
    // Exercise a second namespace without allowing either cleanup to affect the other.
    const otherId = await withTestFixtures(async ({ database: otherDatabase, fixture: other }) => {
      expect(await otherDatabase.collection(collections.universes).findOne({ _id: fixture.universe._id })).not.toBeNull();
      await expect(otherDatabase.collection(collections.universes).updateOne({ _id: other.universe._id }, { $set: { roomCode: fixture.universe.roomCode } }))
        .rejects.toMatchObject({ code: 11000 });
      return other.universe._id;
    });
    expect(await database.collection(collections.universes).findOne({ _id: otherId })).toBeNull();
    for (const name of [collections.galaxies, collections.systems, collections.sessions]) {
      expect(await database.collection(name).countDocuments({ universeId: otherId })).toBe(0);
    }
    expect(await database.collection(collections.universes).findOne({ _id: fixture.universe._id })).not.toBeNull();
  });
}, 60_000);

test.skipIf(disabled)("isolated MongoDB supports cross-collection transactions for lifecycle coordination", async () => {
  await withTestFixtures(async ({ connection, database, fixture }) => {
    const session = connection.startSession();
    try {
      await session.withTransaction(async () => {
        const universe = await database.collection(collections.universes).updateOne({ _id: fixture.universe._id }, { $inc: { writeFence: 1 } }, { session });
        const system = await database.collection(collections.systems).updateOne({ _id: fixture.system._id }, { $inc: { revision: 1 } }, { session });
        expect(universe.matchedCount).toBe(1);
        expect(system.matchedCount).toBe(1);
      }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
      expect(await database.collection(collections.universes).findOne({ _id: fixture.universe._id })).toMatchObject({ writeFence: 1 });
      expect(await database.collection(collections.systems).findOne({ _id: fixture.system._id })).toMatchObject({ revision: 1 });
    } finally {
      await session.endSession();
    }
  });
}, 60_000);
