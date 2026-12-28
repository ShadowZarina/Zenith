import { expect, test } from "bun:test";
import { initializeIndexes, requireProductIndexes } from "./indexes.js";
import { collections } from "../contracts/model.js";

function validProductIndexes() {
  return [
    { name: "unique_room_code", key: { roomCode: 1 }, unique: true },
    { name: "unique_creation_attempt", key: { creationAttemptId: 1 }, unique: true },
    { name: "universe_state", key: { state: 1 } },
    {
      name: "unique_universe_session_token",
      key: { "sessions.tokenVerifier": 1 },
      unique: true,
      partialFilterExpression: { "sessions.tokenVerifier": { $exists: true } },
    },
  ];
}

function databaseWithIndexes(list) {
  return {
    collection(collectionName) {
      expect(collectionName).toBe(collections.universes);
      return {
        listIndexes() {
          return {
            async toArray() {
              return list;
            },
          };
        },
      };
    },
  };
}

test("bootstrap uses additive universe indexes and no document TTL", async () => {
  const indexes = new Map();
  const database = {
    collection(collectionName) {
      return {
        async createIndex(keys, options) {
          const key = `${collectionName}/${options.name}`;
          const spec = { collectionName, keys, options };
          if (indexes.has(key)) expect(indexes.get(key)).toEqual(spec);
          indexes.set(key, spec);
        },
      };
    },
  };
  await initializeIndexes(database);
  await initializeIndexes(database);
  expect(indexes.size).toBe(4);
  expect(indexes.get(`${collections.universes}/unique_room_code`).options.unique).toBe(true);
  expect(indexes.get(`${collections.universes}/unique_creation_attempt`).options.unique).toBe(true);
  const sessionIndex = indexes.get(`${collections.universes}/unique_universe_session_token`);
  expect(sessionIndex.keys).toEqual({ "sessions.tokenVerifier": 1 });
  expect(sessionIndex.options.unique).toBe(true);
  expect(sessionIndex.options.partialFilterExpression).toEqual({ "sessions.tokenVerifier": { $exists: true } });
  const ttl = [...indexes.values()].filter(({ options }) => options.expireAfterSeconds !== undefined);
  expect(ttl).toEqual([]);
});

test("requireProductIndexes passes when all four compatible indexes exist", async () => {
  await expect(requireProductIndexes(databaseWithIndexes(validProductIndexes()))).resolves.toBeUndefined();
});

test("requireProductIndexes rejects missing or incompatible universe_state index", async () => {
  const withoutState = validProductIndexes().filter((index) => index.name !== "universe_state");
  await expect(requireProductIndexes(databaseWithIndexes(withoutState)))
    .rejects.toMatchObject({ status: 503, code: "DATABASE_UNAVAILABLE" });

  const incompatible = [
    { name: "state_other", key: { state: 1 } },
    { name: "universe_state", key: { status: 1 } },
    { name: "universe_state", key: { state: 1, roomCode: 1 } },
    { name: "universe_state", key: { state: 1 }, unique: true },
    { name: "universe_state", key: { state: 1 }, sparse: true },
    { name: "universe_state", key: { state: 1 }, partialFilterExpression: { state: { $exists: true } } },
    { name: "universe_state", key: { state: 1 }, expireAfterSeconds: 60 },
  ];

  for (const badStateIndex of incompatible) {
    await expect(requireProductIndexes(databaseWithIndexes([...withoutState, badStateIndex])))
      .rejects.toMatchObject({ status: 503, code: "DATABASE_UNAVAILABLE" });
  }
});
