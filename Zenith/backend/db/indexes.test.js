import { expect, test } from "bun:test";
import { initializeIndexes } from "./indexes.js";
import { collections } from "../contracts/model.js";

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
