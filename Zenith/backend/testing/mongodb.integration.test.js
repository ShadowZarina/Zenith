import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createApiHandler } from "../api.js";
import { issueCredentials } from "../access/credentials.js";
import { issueSession, readSessionVerifier } from "../access/session-service.js";
import { collections, isSessionCurrent, UNIVERSE_SCHEMA_VERSION } from "../contracts/model.js";
import { initializeIndexes } from "../db/indexes.js";
import { commitUniverseMutation, completeUniverseDeletion } from "../db/universes.js";
import { resumeDeletions } from "../universes/deletion-service.js";
import { createFixtureRecords, withTestFixtures } from "./fixtures.js";
import { apiRequest, origin, sessionCookiePair } from "./access-fixtures.js";

const disabled = process.env.ZENITH_RUN_DB_TESTS !== "1";

function createSender(connection, database) {
  const handler = createApiHandler({
    allowedOrigins: [origin], getDatabase: () => database, isDatabaseReady: connection.isReady,
  });
  return (path, options) => handler(apiRequest(path, options), "127.0.0.1");
}

// The create route generates its own ID. Tag the insert at the test boundary
// and track it before awaiting MongoDB so a lost reply cannot orphan a fixture.
async function withCreatedUniverse(run) {
  await withTestFixtures(async ({ database, fixture, connection }) => {
    const collection = database.collection(collections.universes);
    const input = { creationAttemptId: randomUUID(), name: "Disposable universe", recovery: { kind: "code" } };
    const scope = { fixtureRunId: fixture.fixtureRunId, creationAttemptId: input.creationAttemptId };
    const attemptedIds = new Set();
    const scopedCollection = {
      listIndexes: () => collection.listIndexes(),
      insertOne(record) {
        if (record.creationAttemptId !== scope.creationAttemptId) throw new Error("Unexpected creation attempt.");
        attemptedIds.add(record._id);
        return collection.insertOne({ ...record, fixtureRunId: scope.fixtureRunId });
      },
      findOne: (filter) => collection.findOne({ ...filter, ...scope }),
      find: (filter, options) => collection.find({ ...filter, ...scope }, options),
      replaceOne(filter, record, options) {
        if (!attemptedIds.has(filter._id) || record._id !== filter._id
          || record.fixtureRunId !== scope.fixtureRunId || record.creationAttemptId !== scope.creationAttemptId) {
          throw new Error("Replacement outside the created fixture.");
        }
        return collection.replaceOne({ ...filter, ...scope }, record, options);
      },
      deleteOne(filter) {
        if (!attemptedIds.has(filter._id)) throw new Error("Deletion outside the created fixture.");
        return collection.deleteOne({ ...filter, ...scope });
      },
    };
    const scopedDatabase = {
      collection(name) {
        if (name !== collections.universes) throw new Error("Unexpected fixture collection.");
        return scopedCollection;
      },
    };
    const send = createSender(connection, scopedDatabase);
    try {
      const created = await send("/api/universes", { method: "POST", body: input });
      expect(created.status).toBe(201);
      const { data } = await created.json();
      const owner = sessionCookiePair(created);
      const read = () => collection.findOne({ _id: data.universe.id, ...scope });
      const countCreated = () => collection.countDocuments(scope);
      const readSibling = () => collection.findOne({ _id: fixture.universe._id, fixtureRunId: fixture.fixtureRunId });
      await run({ send, input, data, owner, read, countCreated, readSibling, scopedDatabase });
    } finally {
      for (const _id of attemptedIds) {
        const identity = { _id, ...scope };
        await collection.deleteOne(identity);
        expect(await collection.findOne(identity)).toBeNull();
      }
    }
  });
}

test.skipIf(disabled)("isolated creation persists one owner grant and rejects a duplicate attempt", async () => {
  await withCreatedUniverse(async ({ send, input, data, owner, read, countCreated }) => {
    const stored = await read();
    expect(stored).toMatchObject({
      _id: data.universe.id, creationAttemptId: input.creationAttemptId, roomCode: data.universe.roomCode,
      schemaVersion: UNIVERSE_SCHEMA_VERSION, state: "active", writeFence: 0, galaxies: [], systems: [],
    });
    expect(stored.sessions).toHaveLength(1);
    const request = apiRequest("/api/sessions/current", { cookie: owner });
    expect(stored.sessions[0].tokenVerifier).toBe(readSessionVerifier(request));
    expect(isSessionCurrent(stored.sessions[0], stored)).toBe(true);
    const serialized = JSON.stringify(stored);
    for (const secret of [data.credentials.ownerKey, data.credentials.viewerKey, data.credentials.recovery.code,
      owner.slice("zenith_session=".length)]) {
      expect(serialized.includes(secret)).toBe(false);
    }
    const current = await send("/api/sessions/current", { cookie: owner });
    expect(current.status).toBe(200);
    expect((await current.json()).data).toEqual({
      universe: data.universe, role: "owner", permissions: { canEdit: true, canManageAccess: true },
    });
    const duplicate = await send("/api/universes", {
      method: "POST", body: { ...input, name: "Changed name", creationAttemptId: input.creationAttemptId.toUpperCase() },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.headers.get("set-cookie")).toBeNull();
    expect((await duplicate.json()).error.code).toBe("CONFLICT");
    expect(await countCreated()).toBe(1);
    expect(await read()).toEqual(stored);
  });
}, 60_000);

test.skipIf(disabled)("isolated recovery consumes a code once, rotates owner access and preserves viewers", async () => {
  await withCreatedUniverse(async ({ send, data, owner, read }) => {
    const { universe: { roomCode }, credentials } = data;
    const join = (role, key) => send("/api/sessions", { method: "POST", body: { roomCode, role, key } });
    const viewer = await join("viewer", credentials.viewerKey);
    expect(viewer.status).toBe(200);
    const viewerCookie = sessionCookiePair(viewer);
    const before = await read();
    const password = { kind: "password", password: "  disposable recovery password  " };
    const recover = (recovery, newRecovery) => send("/api/universes/recovery", {
      method: "POST", body: { roomCode, recovery, newRecovery },
    });
    const attempts = await Promise.all([recover(credentials.recovery, password), recover(credentials.recovery, password)]);
    expect(attempts.map((response) => response.status).sort()).toEqual([200, 401]);
    const winner = attempts.find((response) => response.status === 200);
    const denied = attempts.find((response) => response.status === 401);
    expect(denied.headers.get("set-cookie")).toBeNull();
    expect((await denied.json()).error.code).toBe("UNAUTHORIZED");
    const replacement = (await winner.json()).data.credentials;
    expect(replacement.recovery).toEqual({ kind: "password" });
    expect(replacement.viewerKey).toBeUndefined();
    const after = await read();
    expect(after.writeFence).toBe(before.writeFence + 1);
    expect(after.credentials.owner.version).toBe(before.credentials.owner.version + 1);
    expect(after.credentials.recovery.version).toBe(before.credentials.recovery.version + 1);
    expect(after.credentials.viewer).toEqual(before.credentials.viewer);
    expect(JSON.stringify(after).includes(password.password)).toBe(false);
    expect((await recover(credentials.recovery, { kind: "code" })).status).toBe(401);
    expect((await join("owner", credentials.ownerKey)).status).toBe(401);
    expect((await send("/api/sessions/current", { cookie: owner })).status).toBe(401);
    expect((await send("/api/sessions/current", { cookie: sessionCookiePair(winner) })).status).toBe(200);
    expect((await send("/api/sessions/current", { cookie: viewerCookie })).status).toBe(200);
    expect((await join("owner", replacement.ownerKey)).status).toBe(200);
    expect((await recover(password, password)).status).toBe(400);
    const restored = await recover(password, { kind: "code" });
    expect(restored.status).toBe(200);
    expect((await restored.json()).data.credentials.recovery.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect((await send("/api/sessions/current", { cookie: sessionCookiePair(winner) })).status).toBe(401);
    expect((await send("/api/sessions/current", { cookie: viewerCookie })).status).toBe(200);
  });
}, 60_000);

test.skipIf(disabled)("isolated cleanup resumes a durable deletion marker after an interrupted pass", async () => {
  await withCreatedUniverse(async ({ send, data, owner, read, scopedDatabase, readSibling }) => {
    const path = "/api/universes/" + data.universe.id;
    const galaxy = await send(path + "/galaxies", { method: "POST", cookie: owner, body: { name: "Disposable" } });
    expect(galaxy.status).toBe(201);
    const marked = await send(path, { method: "DELETE", cookie: owner });
    expect(marked.status).toBe(202);
    // Interrupt only the delete call. The marker and the worker's discovery
    // query use real MongoDB, and every pass is restricted to this fixture.
    const interrupted = {
      collection(name) {
        const scoped = scopedDatabase.collection(name);
        return {
          ...scoped,
          async deleteOne(filter) {
            expect(filter._id).toBe(data.universe.id);
            throw new Error("Simulated cleanup interruption");
          },
        };
      },
    };
    await expect(resumeDeletions(interrupted)).rejects.toThrow("Simulated cleanup interruption");
    const pending = await read();
    expect(pending.state).toBe("deleting");
    expect(pending.sessions).toEqual([]);
    expect(pending.galaxies).toHaveLength(1);
    expect(pending.systems).toHaveLength(1);
    expect((await send(path, { cookie: owner })).status).toBe(401);
    await resumeDeletions(scopedDatabase);
    expect(await read()).toBeNull();
    await resumeDeletions(scopedDatabase);
    expect(await read()).toBeNull();
    const sibling = await readSibling();
    expect(sibling.state).toBe("active");
    expect(sibling.systems).toHaveLength(1);
  });
}, 60_000);

test.skipIf(disabled)("isolated access, graph persistence, revocation and deletion through the HTTP handler", async () => {
  await withTestFixtures(async ({ database, fixture, connection }) => {
    const { universe, system } = fixture;
    const { record, issuance } = await issueCredentials({ kind: "code" });
    const initial = issueSession({ ...universe, credentials: record.credentials, sessions: [] }, "owner");
    const committed = await commitUniverseMutation(database, universe, initial.candidate);
    expect(committed.fixtureRunId).toBe(fixture.fixtureRunId);
    const send = createSender(connection, database);
    const join = async (role) => {
      const response = await send("/api/sessions", {
        method: "POST", body: { roomCode: universe.roomCode, role, key: issuance[role + "Key"] },
      });
      expect(response.status).toBe(200);
      return sessionCookiePair(response);
    };
    const owner = "zenith_session=" + initial.token;
    const viewer = await join("viewer");
    const systemPath = "/api/systems/" + system._id;
    const body = {
      expectedRevision: 0,
      stars: [{ id: "star", name: "Library", galaxyId: system.galaxyId, systemId: system._id, position: { x: 1, y: 2 } }],
      connections: [],
    };
    const save = (cookie) => send(systemPath + "/graph", { method: "PUT", cookie, body });
    expect((await save(viewer)).status).toBe(403);
    const responses = await Promise.all([save(owner), save(owner)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const reopened = await join("owner");
    for (const cookie of [reopened, viewer]) {
      const response = await send(systemPath, { cookie });
      expect((await response.json()).data).toMatchObject({ revision: 1, graph: { stars: body.stars } });
    }
    const path = "/api/universes/" + universe._id;
    const revoke = await send(path + "/keys/rotate", {
      method: "POST", cookie: reopened, body: { role: "viewer", action: "revoke" },
    });
    expect(revoke.status).toBe(200);
    expect((await send(systemPath, { cookie: viewer })).status).toBe(401);
    const marked = await send(path, { method: "DELETE", cookie: reopened });
    expect(marked.status).toBe(202);
    expect((await save(owner)).status).toBe(401);
    // Only this fixture's marker is eligible. Never sweep other test runs.
    const collection = database.collection(collections.universes);
    const identity = { _id: universe._id, fixtureRunId: fixture.fixtureRunId };
    const stored = await collection.findOne(identity);
    expect(stored.state).toBe("deleting");
    expect(stored.sessions).toEqual([]);
    expect((await completeUniverseDeletion(database, stored._id)).deletedCount).toBe(1);
    expect(await collection.findOne(identity)).toBeNull();
  });
}, 60_000);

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
    deleting.viewerAccess = "off";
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
