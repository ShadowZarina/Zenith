import { expect, test } from "bun:test";
import { BSON } from "mongodb";
import { createFixtureRecords } from "../testing/fixtures.js";
import { limits, MAX_UNIVERSE_METADATA_BYTES, UNIVERSE_SCHEMA_VERSION } from "../contracts/model.js";
import { validateGraphSave } from "../graph/validate.js";
import {
  assertUniverseAggregate, commitSystemGraphUpdate, commitUniverseMutation,
  completeUniverseDeletion, insertUniverse, measureSystemGraphBudget,
} from "./universes.js";

test("a universe is bounded and enforces unique embedded identities and hierarchy", () => {
  const { universe } = createFixtureRecords();
  expect(() => assertUniverseAggregate(universe)).not.toThrow();
  expect(() => assertUniverseAggregate({ ...universe, systems: [] })).toThrow("default system");
  expect(() => assertUniverseAggregate({ ...universe, systems: [...universe.systems, { ...universe.systems[0], _id: "second-default" }] })).toThrow("one default");
  expect(() => assertUniverseAggregate({ ...universe, systems: [{ ...universe.systems[0], name: "Main Hub" }] })).not.toThrow();
  expect(() => assertUniverseAggregate({ ...universe, systems: [{ ...universe.systems[0], galaxyId: "other" }] })).toThrow("Invalid star system");
  expect(() => assertUniverseAggregate({ ...universe, sessions: [...universe.sessions, { ...universe.sessions[0], _id: "second-session" }] })).toThrow("duplicate embedded session");
  expect(() => assertUniverseAggregate({ ...universe, sessions: Array(limits.sessions + 1).fill(universe.sessions[0]) })).toThrow("record limit");
  expect(() => assertUniverseAggregate({ ...universe, name: "x".repeat(MAX_UNIVERSE_METADATA_BYTES) })).toThrow("storage or record limit");
});

test("individually valid graphs must fit the combined universe budget", () => {
  const { universe, system } = createFixtureRecords();
  const systems = Array.from({ length: 14 }, (_, index) => {
    const systemId = `system-${index}`;
    const parent = { universeId: universe._id, galaxyId: system.galaxyId, systemId };
    const stars = Array.from({ length: limits.stars }, (_, starIndex) => ({
      id: `star-${starIndex}`, name: "Star", galaxyId: parent.galaxyId, systemId,
      position: { x: starIndex, y: 0 }, description: "x".repeat(1800),
    }));
    const graph = validateGraphSave({ expectedRevision: 0, stars, connections: [] }, parent);
    return {
      ...system, _id: systemId, isDefault: index === 0, name: index === 0 ? "General" : "Other",
      stars: graph.stars, connections: graph.connections,
    };
  });
  expect(() => assertUniverseAggregate({ ...universe, systems: systems.slice(0, 12) })).not.toThrow();
  expect(() => assertUniverseAggregate({ ...universe, systems })).toThrow("storage or record limit");
});

test("viewers cannot take the last owner slot", () => {
  const { universe, session } = createFixtureRecords();
  const viewers = Array.from({ length: limits.sessions }, (_, index) => ({
    ...session, role: "viewer", _id: `viewer-${index}`, tokenVerifier: index.toString(16).padStart(64, "0"),
  }));
  expect(() => assertUniverseAggregate({ ...universe, sessions: viewers })).toThrow("record limit");
  expect(() => assertUniverseAggregate({ ...universe, sessions: [...viewers.slice(0, limits.viewerSessions), session] })).not.toThrow();
});

test("insert and mutation use one collection, guard the fence, and never upsert", async () => {
  const { universe } = createFixtureRecords();
  let result = { matchedCount: 1 };
  const operations = [];
  const database = {
    collection(name) {
      expect(name).toBe("universes");
      return {
        async insertOne(record) { operations.push(["insert", record]); },
        async replaceOne(filter, record, options) { operations.push(["replace", filter, record, options]); return result; },
        async deleteOne(filter) { operations.push(["delete", filter]); return { deletedCount: 1 }; },
      };
    },
  };
  await insertUniverse(database, universe);
  expect(operations[0]).toEqual(["insert", universe]);
  const candidate = structuredClone(universe);
  candidate.sessions = [];
  const now = new Date();
  const committed = await commitUniverseMutation(database, universe, candidate, now);
  expect(committed.writeFence).toBe(1);
  expect(committed.updatedAt).toBe(now);
  expect(universe.sessions).toHaveLength(1);
  expect(operations[1]).toEqual(["replace", { _id: universe._id, schemaVersion: UNIVERSE_SCHEMA_VERSION, state: "active", writeFence: 0 }, committed, { upsert: false }]);
  result = { matchedCount: 0 };
  expect(await commitUniverseMutation(database, universe, candidate)).toBeNull();
  await expect(commitUniverseMutation(database, universe, { ...candidate, roomCode: "other" })).rejects.toThrow("identity");
  await expect(commitUniverseMutation(database, { ...universe, state: "deleting" }, candidate)).rejects.toThrow("active universe");
  await completeUniverseDeletion(database, universe._id);
  expect(operations.at(-1)).toEqual(["delete", { _id: universe._id, schemaVersion: UNIVERSE_SCHEMA_VERSION, state: "deleting" }]);
});

test("a deletion marker must revoke all grants and advance all credential versions before storage", async () => {
  const { universe } = createFixtureRecords();
  const candidate = structuredClone(universe);
  candidate.state = "deleting";
  candidate.deletionStartedAt = new Date();
  const database = { collection() { throw new Error("Should reject before storage."); } };
  await expect(commitUniverseMutation(database, universe, candidate)).rejects.toThrow("invalidated access");
  candidate.sessions = [];
  for (const credential of Object.values(candidate.credentials)) credential.verifier = null;
  await expect(commitUniverseMutation(database, universe, candidate)).rejects.toThrow("SHA-256 verifier");
  candidate.viewerAccess = "off";
  await expect(commitUniverseMutation(database, universe, candidate)).rejects.toThrow("credential version");
});

test("viewerAccess mode and viewer verifier stay paired on every aggregate", () => {
  const { universe } = createFixtureRecords();
  expect(() => assertUniverseAggregate({ ...universe, viewerAccess: "invalid" })).toThrow("versioned universe");
  expect(() => assertUniverseAggregate({ ...universe, viewerAccess: "public" })).toThrow("null verifier");
  expect(() => assertUniverseAggregate({ ...universe, viewerAccess: "off" })).toThrow("null verifier");
  expect(() => assertUniverseAggregate({
    ...universe, viewerAccess: "public", credentials: { ...universe.credentials, viewer: { verifier: null, version: 1 } },
  })).not.toThrow();
  expect(() => assertUniverseAggregate({
    ...universe, viewerAccess: "key", credentials: { ...universe.credentials, viewer: { verifier: null, version: 1 } },
  })).toThrow("SHA-256 verifier");
});

test("optional stored starCount and connectionCount must match array lengths", () => {
  const { universe } = createFixtureRecords();
  expect(() => assertUniverseAggregate({
    ...universe,
    systems: [{ ...universe.systems[0], starCount: 0, connectionCount: 0 }],
  })).not.toThrow();
  expect(() => assertUniverseAggregate({
    ...universe,
    systems: [{ ...universe.systems[0], starCount: 1 }],
  })).toThrow("Invalid star system");
  expect(() => assertUniverseAggregate({
    ...universe,
    systems: [{ ...universe.systems[0], connectionCount: 1 }],
  })).toThrow("Invalid star system");
});

test("commitSystemGraphUpdate executes one guarded atomic updateOne and increments writeFence", async () => {
  const { universe, session, system } = createFixtureRecords();
  const calls = [];
  let result = { matchedCount: 1, modifiedCount: 1 };
  const database = {
    collection(name) {
      expect(name).toBe("universes");
      return {
        async updateOne(filter, update, options) {
          calls.push({ filter, update, options });
          return result;
        },
      };
    },
  };
  const now = new Date("2026-12-28T01:00:00Z");
  const stars = [{
    id: "star-1", name: "Alpha", galaxyId: system.galaxyId, systemId: system._id,
    position: { x: 1, y: 2 },
  }];
  const ok = await commitSystemGraphUpdate(database, {
    universeId: universe._id, session, systemId: system._id,
    expectedRevision: 0, stars, connections: [], now,
  });
  expect(ok).toBe(true);
  expect(calls).toEqual([{
    filter: {
      _id: universe._id,
      schemaVersion: UNIVERSE_SCHEMA_VERSION,
      state: "active",
      writeFence: { $lt: Number.MAX_SAFE_INTEGER },
      "credentials.owner.version": session.credentialVersion,
      sessions: {
        $elemMatch: {
          _id: session._id,
          tokenVerifier: session.tokenVerifier,
          role: "owner",
          credentialVersion: session.credentialVersion,
          revokedAt: null,
          expiresAt: { $gt: now },
        },
      },
      systems: {
        $elemMatch: {
          _id: system._id,
          universeId: universe._id,
          revision: 0,
        },
      },
    },
    update: {
      $set: {
        "systems.$[sys].stars": stars,
        "systems.$[sys].connections": [],
        "systems.$[sys].starCount": 1,
        "systems.$[sys].connectionCount": 0,
        "systems.$[sys].revision": 1,
        "systems.$[sys].updatedAt": now,
        updatedAt: now,
      },
      $inc: { writeFence: 1 },
    },
    options: {
      arrayFilters: [{ "sys._id": system._id, "sys.universeId": universe._id, "sys.revision": 0 }],
      upsert: false,
    },
  }]);

  result = { matchedCount: 0, modifiedCount: 0 };
  const missed = await commitSystemGraphUpdate(database, {
    universeId: universe._id, session, systemId: system._id,
    expectedRevision: 0, stars, connections: [], expectedWriteFence: 4, now,
  });
  expect(missed).toBe(false);
  expect(calls[1].filter.writeFence).toBe(4);
});

test("measureSystemGraphBudget computes the exact BSON content delta", () => {
  const { universe, system } = createFixtureRecords();
  const updated = {
    ...system,
    revision: 1,
    stars: [{
      id: "star-1", name: "Alpha", galaxyId: system.galaxyId, systemId: system._id,
      position: { x: 1, y: 2 }, description: "note",
    }],
    connections: [],
    starCount: 1,
    connectionCount: 0,
  };
  const { nextContentBytes } = measureSystemGraphBudget(universe, system, updated);
  const direct = BSON.calculateObjectSize({ galaxies: universe.galaxies, systems: [updated] });
  expect(nextContentBytes).toBe(direct);
});
