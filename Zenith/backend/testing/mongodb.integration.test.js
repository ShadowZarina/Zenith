import { expect, test } from "bun:test";
import { collections, isSessionCurrent, UNIVERSE_SCHEMA_VERSION } from "../contracts/model.js";
import { initializeIndexes } from "../db/indexes.js";
import { commitUniverseMutation, completeUniverseDeletion } from "../db/universes.js";
import { createFixtureRecords, withTestFixtures } from "./fixtures.js";

const disabled = process.env.ZENITH_RUN_DB_TESTS !== "1";

test.skipIf(disabled)("isolated MongoDB aggregate, indexes, uniqueness and fixture cleanup", async () => {
  await withTestFixtures(async ({ database, connection, fixture }) => {
    expect(await connection.isReady()).toBe(true);
    await initializeIndexes(database);
    const universes = database.collection(collections.universes);
    const indexes = await universes.listIndexes().toArray();
    expect(indexes.find((index) => index.name === "unique_room_code")?.unique).toBe(true);
    expect(indexes.find((index) => index.name === "unique_universe_session_token")?.unique).toBe(true);
    expect(indexes.some((index) => index.expireAfterSeconds !== undefined)).toBe(false);
    const stored = await universes.findOne({ _id: fixture.universe._id });
    expect(stored.schemaVersion).toBe(UNIVERSE_SCHEMA_VERSION);
    expect(stored.systems[0]).toMatchObject({ revision: 0, stars: [], connections: [] });
    expect(stored.galaxies[0]._id).toBe(fixture.galaxy._id);
    expect(isSessionCurrent(stored.sessions[0], stored)).toBe(true);

    const otherId = await withTestFixtures(async ({ database: otherDatabase, fixture: other }) => {
      const otherUniverses = otherDatabase.collection(collections.universes);
      expect(await otherUniverses.findOne({ _id: fixture.universe._id })).not.toBeNull();
      // Deliberate duplicate writes are limited to this disposable fixture.
      await expect(otherUniverses.updateOne({ _id: other.universe._id }, { $set: { roomCode: fixture.universe.roomCode } })).rejects.toMatchObject({ code: 11000 });
      await expect(otherUniverses.updateOne({ _id: other.universe._id }, { $set: { "sessions.0.tokenVerifier": fixture.session.tokenVerifier } })).rejects.toMatchObject({ code: 11000 });
      return other.universe._id;
    });
    expect(await universes.findOne({ _id: otherId })).toBeNull();
    expect(await universes.findOne({ _id: fixture.universe._id })).not.toBeNull();
  });
}, 60_000);

test.skipIf(disabled)("standalone atomic fence excludes racing saves and stale authorization", async () => {
  await withTestFixtures(async ({ database, fixture }) => {
    const universes = database.collection(collections.universes);
    const original = await universes.findOne({ _id: fixture.universe._id });
    const joined = structuredClone(original);
    const otherOwner = {
      ...original.sessions[0], _id: `${fixture.fixtureRunId}-second-owner`,
      tokenVerifier: createFixtureRecords().session.tokenVerifier,
    };
    joined.sessions.push(otherOwner);
    const initial = await commitUniverseMutation(database, original, joined);
    const first = structuredClone(initial);
    const second = structuredClone(initial);
    first.systems[0].revision = 1;
    second.systems[0].revision = 1;
    const racing = await Promise.all([
      commitUniverseMutation(database, initial, first),
      commitUniverseMutation(database, initial, second),
    ]);
    expect(racing.filter(Boolean)).toHaveLength(1);
    const current = await universes.findOne({ _id: initial._id });
    expect(current.writeFence).toBe(2);
    expect(current.systems[0].revision).toBe(1);

    const logout = structuredClone(current);
    logout.sessions = logout.sessions.filter((grant) => grant._id !== fixture.session._id);
    const revoked = await commitUniverseMutation(database, current, logout);
    expect(revoked.writeFence).toBe(3);
    expect(isSessionCurrent(current.sessions[0], revoked)).toBe(false);
    expect(isSessionCurrent(otherOwner, revoked)).toBe(true);
    const stale = structuredClone(current);
    stale.systems[0].revision = 2;
    expect(await commitUniverseMutation(database, current, stale)).toBeNull();
    expect((await universes.findOne({ _id: current._id })).systems[0].revision).toBe(1);

    // Deletion of an active universe is unavailable until the authorized marker commits.
    expect((await completeUniverseDeletion(database, revoked._id)).deletedCount).toBe(0);
    const deleting = structuredClone(revoked);
    deleting.state = "deleting";
    deleting.deletionStartedAt = new Date();
    deleting.sessions = [];
    for (const credential of Object.values(deleting.credentials)) {
      credential.verifier = null;
      credential.version++;
    }
    const marked = await commitUniverseMutation(database, revoked, deleting);
    expect(marked.state).toBe("deleting");
    expect(isSessionCurrent(otherOwner, marked)).toBe(false);
    expect(await commitUniverseMutation(database, revoked, structuredClone(revoked))).toBeNull();
    expect((await completeUniverseDeletion(database, marked._id)).deletedCount).toBe(1);
    expect(await universes.findOne({ _id: marked._id })).toBeNull();
    expect(await commitUniverseMutation(database, revoked, structuredClone(revoked))).toBeNull();
  });
}, 60_000);
