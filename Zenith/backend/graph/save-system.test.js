import { expect, test } from "bun:test";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { createGalaxy } from "../hierarchy/create-galaxy.js";
import { createSystem } from "../hierarchy/create-system.js";
import { joinUniverse } from "../access/join.js";
import { logoutSession } from "../access/logout.js";
import { readUniverse } from "../universes/read.js";
import { limits } from "../contracts/model.js";
import { validateGraphSave } from "./validate.js";
import { readSystem } from "./read-system.js";
import { saveSystem } from "./save-system.js";

async function fixture() {
  const { database, universe, cookie, request, credentials } = await accessFixture();
  const named = () => apiRequest("/api/example", { method: "POST", cookie, body: { name: "Maps" } });
  const { data: { system, galaxy } } = await (await createGalaxy(database, named(), universe.id)).json();
  const { data: second } = await (await createSystem(database, named(), galaxy.id)).json();
  const viewer = await joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey });
  const star = (id) => ({ id, name: id, galaxyId: galaxy.id, systemId: system.id, position: { x: 42, y: -2 } });
  const body = { expectedRevision: 0, stars: [star("one"), star("two")], connections: [
    { id: "link", source: "one", target: "two", tags: ["friend"] },
  ] };
  const save = (draft, hook, target = system.id) => saveSystem(database,
    apiRequest("/api/example", { method: "PUT", cookie, body: draft }), target, hook);
  return { database, universe, galaxy, request, credentials, cookie, system, second: second.system, viewer: sessionCookiePair(viewer), body, save };
}

test("a fresh system opens empty and later reads return only its committed public graph", async () => {
  const { database, universe, cookie, viewer, system, body, save } = await fixture();
  const read = async (session) => (await readSystem(database, apiRequest("/api/example", { cookie: session }), system.id)).json();
  expect(await read(cookie)).toEqual({ data: { system, revision: 0, graph: { stars: [], connections: [] } } });
  const { data } = await (await save(body)).json();
  expect(data.revision).toBe(1);
  expect(data.graph).toEqual({ stars: body.stars, connections: body.connections });
  expect(await read(viewer)).toEqual({ data });
  expect(await read(cookie)).toEqual({ data });
  const hierarchy = await (await readUniverse(database, apiRequest("/api/example", { cookie }), universe.id)).json();
  expect(hierarchy.data.systems.find((item) => item.id === system.id)).toMatchObject({
    revision: 1, starCount: 2, connectionCount: 1,
  });
  const repeat = await save({ ...body, expectedRevision: 1 });
  expect((await repeat.json()).data.revision).toBe(2);
  const remove = await save({ expectedRevision: 2, stars: [body.stars[0]], connections: [] });
  expect((await remove.json()).data.graph.connections).toEqual([]);
  const afterRemove = await (await readUniverse(database, apiRequest("/api/example", { cookie }), universe.id)).json();
  expect(afterRemove.data.systems.find((item) => item.id === system.id)).toMatchObject({
    revision: 3, starCount: 1, connectionCount: 0,
  });
});

test("invalid graphs, unrelated systems and viewer writes never reach storage", async () => {
  const { database, viewer, system, body, save } = await fixture();
  const other = await accessFixture(database);
  let writes = 0;
  database.universes.updateOne = async () => { writes++; throw new Error("unexpected"); };
  database.universes.replaceOne = async () => { writes++; throw new Error("unexpected"); };
  await expect(readSystem(database, apiRequest("/api/example", { cookie: other.cookie }), system.id))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(saveSystem(database, apiRequest("/api/example", { method: "PUT", cookie: viewer, body }), system.id))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  for (const invalid of [
    { ...body, stars: [{ ...body.stars[0], galaxyId: "foreign" }] },
    { ...body, stars: [body.stars[0]] },
    { ...body, stars: [{ ...body.stars[0], selected: true }] },
    { ...body, connections: [...body.connections, { id: "reverse", source: "two", target: "one" }] },
  ]) {
    await expect(save(invalid)).rejects.toMatchObject({ code: "INVALID_GRAPH" });
  }
  expect(writes).toBe(0);
});

test("same-revision competitors yield one commit and one authorized conflict", async () => {
  const { system, universe, body, save } = await fixture();
  const events = [];
  const notify = (event) => events.push(event);
  const results = await Promise.allSettled([save(body, notify), save({ ...body, connections: [] }, notify)]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find((result) => result.status === "rejected").reason).toMatchObject({
    code: "REVISION_CONFLICT", details: { currentRevision: 1 },
  });
  expect(events).toEqual([{ type: "system.updated", universeId: universe.id, systemId: system.id, revision: 1 }]);
});

test("concurrent growing saves on different systems serialize on writeFence and both commit", async () => {
  const { database, universe, second, body, save } = await fixture();
  const original = structuredClone(body);
  let updateCalls = 0;
  let replaceCalls = 0;
  const updateOne = database.universes.updateOne;
  const replaceOne = database.universes.replaceOne;
  database.universes.updateOne = async (filter, update, options) => {
    updateCalls++;
    expect(typeof filter.writeFence).toBe("number");
    return updateOne(filter, update, options);
  };
  database.universes.replaceOne = async (...args) => { replaceCalls++; return replaceOne(...args); };
  await Promise.all([save(body), save({ expectedRevision: 0, stars: [], connections: [] }, undefined, second.id)]);
  expect(database.records.get(universe.id).systems.map((item) => item.revision)).toEqual([1, 1]);
  expect(updateCalls).toBe(3);
  expect(replaceCalls).toBe(0);
  expect(body).toEqual(original);
});

test("a concurrent viewer join during a growing graph save retries cleanly and preserves both writes", async () => {
  const { database, universe, request, credentials, body, save } = await fixture();
  const sessionsBefore = database.records.get(universe.id).sessions.length;
  let updateCalls = 0;
  let joined = false;
  const updateOne = database.universes.updateOne;
  database.universes.updateOne = async (filter, update, options) => {
    updateCalls++;
    if (!joined) {
      joined = true;
      await joinUniverse(database, request, {
        roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
      });
    }
    return updateOne(filter, update, options);
  };
  const response = await save(body);
  expect(response.status).toBe(200);
  expect(updateCalls).toBe(2);
  const stored = database.records.get(universe.id);
  expect(stored.sessions).toHaveLength(sessionsBefore + 1);
  expect(stored.systems[0].revision).toBe(1);
  expect(stored.systems[0].starCount).toBe(2);
  expect(stored.systems[0].connectionCount).toBe(1);
});

test("a star move (non-growing save) stays lock-free and succeeds in one updateOne during a viewer join", async () => {
  const { database, universe, request, credentials, body, save } = await fixture();
  await save(body);
  const sessionsBefore = database.records.get(universe.id).sessions.length;
  const moved = {
    ...body,
    expectedRevision: 1,
    stars: [{ ...body.stars[0], position: { x: 100, y: -10 } }, body.stars[1]],
  };
  let updateCalls = 0;
  let joined = false;
  const seenFilters = [];
  const updateOne = database.universes.updateOne;
  database.universes.updateOne = async (filter, update, options) => {
    updateCalls++;
    seenFilters.push(filter);
    if (!joined) {
      joined = true;
      await joinUniverse(database, request, {
        roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
      });
    }
    return updateOne(filter, update, options);
  };
  const response = await save(moved);
  expect(response.status).toBe(200);
  expect(updateCalls).toBe(1);
  expect(seenFilters[0].writeFence).toEqual({ $lt: Number.MAX_SAFE_INTEGER });
  const stored = database.records.get(universe.id);
  expect(stored.sessions).toHaveLength(sessionsBefore + 1);
  expect(stored.systems[0].revision).toBe(2);
  expect(stored.systems[0].stars[0].position).toEqual({ x: 100, y: -10 });
});

test("a graph save that would exceed the universe content budget is rejected before writing", async () => {
  const { database, universe, galaxy, system, save } = await fixture();
  const stored = database.records.get(universe.id);
  const parent = { universeId: universe.id, galaxyId: galaxy.id, systemId: system.id };
  const largeStars = Array.from({ length: limits.stars }, (_, index) => ({
    id: `star-${index}`, name: "Star", galaxyId: galaxy.id, systemId: system.id,
    position: { x: index, y: 0 }, description: "x".repeat(1800),
  }));
  const largeGraph = validateGraphSave({ expectedRevision: 0, stars: largeStars, connections: [] }, parent);
  for (let i = 0; i < 12; i++) {
    stored.systems.push({
      ...stored.systems[0], _id: `filler-${i}`, isDefault: false, name: "Filler",
      stars: structuredClone(largeGraph.stars), connections: [], starCount: limits.stars, connectionCount: 0,
    });
  }
  let writes = 0;
  database.universes.updateOne = async () => { writes++; return { matchedCount: 1 }; };
  await expect(save(largeGraph)).rejects.toMatchObject({ code: "UNIVERSE_LIMIT", details: { field: "hierarchy" } });
  expect(writes).toBe(0);
});

test("logout during a save forces reauthorization and prevents a stale write", async () => {
  const { database, universe, cookie, body, save } = await fixture();
  const updateOne = database.universes.updateOne;
  database.universes.updateOne = async (filter, update, options) => {
    database.universes.updateOne = updateOne;
    await logoutSession(database, apiRequest("/api/sessions/current", { method: "DELETE", cookie }));
    return updateOne(filter, update, options);
  };
  await expect(save(body)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect(database.records.get(universe.id).systems[0].revision).toBe(0);
});

test("a lost acknowledgement cannot trigger another write or a notification", async () => {
  const { database, universe, body, save } = await fixture();
  let calls = 0;
  const updateOne = database.universes.updateOne;
  database.universes.updateOne = async (...args) => {
    await updateOne(...args);
    throw new Error("lost acknowledgement");
  };
  await expect(save(body, () => calls++)).rejects.toMatchObject({ code: "DATABASE_UNAVAILABLE" });
  expect(calls).toBe(0);
  expect(database.records.get(universe.id).systems[0].revision).toBe(1);
});
