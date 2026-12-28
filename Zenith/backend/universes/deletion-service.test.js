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
