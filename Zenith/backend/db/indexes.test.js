import { expect, test } from "bun:test";
import { initializeIndexes } from "./indexes.js";
import { collections } from "../contracts/model.js";

test("bootstrap uses stable, additive indexes and TTL only for sessions", async () => {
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
  expect(indexes.size).toBe(9);
  expect(indexes.get(`${collections.universes}/unique_room_code`).options.unique).toBe(true);
  expect(indexes.get(`${collections.universes}/unique_creation_attempt`).options.unique).toBe(true);
  expect(indexes.get(`${collections.systems}/system_hierarchy`).keys).toEqual({ universeId: 1, galaxyId: 1 });
  expect(indexes.get(`${collections.systems}/unique_default_system`).options.partialFilterExpression).toEqual({ isDefault: true });
  expect(indexes.get(`${collections.sessions}/unique_session_token`).options.unique).toBe(true);
  const ttl = [...indexes.values()].filter(({ options }) => options.expireAfterSeconds !== undefined);
  expect(ttl).toEqual([{ collectionName: collections.sessions, keys: { expiresAt: 1 }, options: { name: "session_expiry", expireAfterSeconds: 0 } }]);
});
