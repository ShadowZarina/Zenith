import { expect, test } from "bun:test";
import { accessFixture, apiRequest } from "../testing/access-fixtures.js";
import { requireSession } from "../access/authorization.js";
import { markUniverseDeleting, resumeDeletions } from "./deletion-service.js";

test("deletion revokes every grant before acknowledging the durable marker", async () => {
  const { database, universe, cookie } = await accessFixture();
  const other = await accessFixture(database);
  const incoming = apiRequest("/api/universes/" + universe.id, { method: "DELETE", cookie });
  await expect(markUniverseDeleting(database, incoming, other.universe.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const response = await markUniverseDeleting(database, incoming, universe.id);
  expect(response.status).toBe(202);
  expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  const stored = database.records.get(universe.id);
  expect(stored.state).toBe("deleting");
  expect(stored.sessions).toEqual([]);
  expect(stored.deletionStartedAt).toBeInstanceOf(Date);
  for (const credential of Object.values(stored.credentials)) {
    expect(credential).toMatchObject({ verifier: null, version: 2 });
  }
  await expect(requireSession(database, incoming)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await resumeDeletions(database);
  await resumeDeletions(database);
  expect(database.records.has(universe.id)).toBe(false);
  expect(database.records.has(other.universe.id)).toBe(true);
});

test("deletion sweep continues past a failing document and logs safe JSON", async () => {
  const { database, universe: first, cookie: firstCookie } = await accessFixture();
  const second = await accessFixture(database);
  const third = await accessFixture(database);
  await markUniverseDeleting(database, apiRequest("/api/universes/" + first.id, { method: "DELETE", cookie: firstCookie }), first.id);
  await markUniverseDeleting(database, apiRequest("/api/universes/" + second.universe.id, { method: "DELETE", cookie: second.cookie }), second.universe.id);
  await markUniverseDeleting(database, apiRequest("/api/universes/" + third.universe.id, { method: "DELETE", cookie: third.cookie }), third.universe.id);

  const secretDetail = "mongodb://secret-user:secret-pass@host/db";
  const flakyDatabase = {
    collection(name) {
      const col = database.collection(name);
      return {
        find: (...args) => col.find(...args),
        async deleteOne(filter) {
          if (filter._id === first.id) throw new Error(secretDetail);
          return col.deleteOne(filter);
        },
      };
    },
  };

  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    await resumeDeletions(flakyDatabase);
  } finally {
    console.error = originalError;
  }

  expect(database.records.has(first.id)).toBe(true);
  expect(database.records.has(second.universe.id)).toBe(false);
  expect(database.records.has(third.universe.id)).toBe(false);
  expect(logged).toHaveLength(1);
  expect(logged[0]).toHaveLength(1);
  expect(logged[0][0]).not.toContain(secretDetail);
  expect(JSON.parse(logged[0][0])).toEqual({ event: "deletion.item_failed", universeId: first.id });
});
