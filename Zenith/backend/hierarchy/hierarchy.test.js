import { expect, test } from "bun:test";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { joinUniverse } from "../access/join.js";
import { readUniverse } from "../universes/read.js";
import { createGalaxy } from "./create-galaxy.js";
import { createSystem } from "./create-system.js";
import { renameGalaxy, renameSystem, renameUniverse } from "./rename.js";

const named = (cookie, name) => apiRequest("/api/example", { method: "POST", cookie, body: { name } });
const patchNamed = (cookie, name) => apiRequest("/api/example", { method: "PATCH", cookie, body: { name } });

test("each galaxy gets one General system and both roles see the same public hierarchy", async () => {
  const { database, universe, cookie, request, credentials } = await accessFixture();
  const galaxy = await createGalaxy(database, named(cookie, "  One  "), universe.id);
  expect(galaxy.status).toBe(201);
  const { data: first } = await galaxy.json();
  const { data: second } = await (await createGalaxy(database, named(cookie, "Two"), universe.id)).json();
  const { data: extra } = await (await createSystem(database, named(cookie, "Map"), first.galaxy.id)).json();
  expect(first.galaxy.name).toBe("One");
  expect(first.system).toEqual({
    id: first.system.id, name: "General", isDefault: true, galaxyId: first.galaxy.id, universeId: universe.id,
  });
  expect(extra.system.isDefault).toBe(false);
  const viewer = await joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  });
  for (const session of [cookie, sessionCookiePair(viewer)]) {
    const response = await readUniverse(database, apiRequest("/api/example", { cookie: session }), universe.id);
    const { data } = await response.json();
    expect(data.galaxies).toEqual([first.galaxy, second.galaxy]);
    expect(data.systems).toEqual([first.system, second.system, extra.system].map((system) => ({
      ...system, revision: 0, starCount: 0, connectionCount: 0,
    })));
  }
});

test("bad names, unrelated parents and viewer writes leave the hierarchy intact", async () => {
  const { database, universe, cookie, request, credentials } = await accessFixture();
  const { data } = await (await createGalaxy(database, named(cookie, "One"), universe.id)).json();
  const viewer = await joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  });
  const other = await accessFixture(database);
  const incoming = () => named(sessionCookiePair(viewer), "New");
  await expect(createGalaxy(database, incoming(), universe.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(createSystem(database, incoming(), data.galaxy.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(createSystem(database, named(other.cookie, "New"), data.galaxy.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(createGalaxy(database, named(cookie, "New"), other.universe.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  for (const name of [" ", null, "x".repeat(121)]) {
    await expect(createGalaxy(database, named(cookie, name), universe.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  }
  const extra = apiRequest("/api/example", { method: "POST", cookie, body: { name: "Map", isDefault: true } });
  await expect(createSystem(database, extra, data.galaxy.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  expect(database.records.get(universe.id).systems).toHaveLength(1);
});

test("racing galaxy creates preserve both defaults and an unacknowledged write cannot leave an orphan", async () => {
  const { database, universe, cookie } = await accessFixture();
  const create = (name) => createGalaxy(database, named(cookie, name), universe.id);
  await Promise.all([create("One"), create("Two")]);
  const saved = database.records.get(universe.id);
  expect(saved.galaxies).toHaveLength(2);
  expect(saved.systems.map((system) => system.galaxyId)).toEqual(saved.galaxies.map((galaxy) => galaxy._id));
  database.universes.replaceOne = async () => { throw new Error("failed"); };
  await expect(create("Three")).rejects.toMatchObject({ code: "DATABASE_UNAVAILABLE" });
  expect(database.records.get(universe.id)).toEqual(saved);
});

test("the universe limit rejects the whole galaxy and its default system", async () => {
  const { database, universe, cookie } = await accessFixture();
  const create = () => createGalaxy(database, named(cookie, "New"), universe.id);
  for (let index = 0; index < 16; index++) await create();
  await expect(create()).rejects.toMatchObject({ code: "UNIVERSE_LIMIT", details: { field: "galaxies", limit: 16 } });
  expect(database.records.get(universe.id).systems).toHaveLength(16);
});

test("createGalaxy and createSystem emit hierarchy.updated after commit and ignore callback errors", async () => {
  const { database, universe, cookie } = await accessFixture();
  const events = [];
  const notify = async (event) => { events.push(event); };

  const galaxyResponse = await createGalaxy(database, named(cookie, "One"), universe.id, notify);
  expect(galaxyResponse.status).toBe(201);
  const { data: galaxyData } = await galaxyResponse.json();
  expect(events).toEqual([{ type: "hierarchy.updated", universeId: universe.id }]);

  const systemResponse = await createSystem(database, named(cookie, "Map"), galaxyData.galaxy.id, notify);
  expect(systemResponse.status).toBe(201);
  expect(events).toEqual([
    { type: "hierarchy.updated", universeId: universe.id },
    { type: "hierarchy.updated", universeId: universe.id },
  ]);

  await expect(createGalaxy(database, named(cookie, " "), universe.id, notify)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  expect(events).toHaveLength(2);

  const failingNotify = async () => { throw new Error("live hub unavailable"); };
  const secondGalaxy = await createGalaxy(database, named(cookie, "Two"), universe.id, failingNotify);
  expect(secondGalaxy.status).toBe(201);
  const secondSystem = await createSystem(database, named(cookie, "Extra"), galaxyData.galaxy.id, failingNotify);
  expect(secondSystem.status).toBe(201);
  expect(database.records.get(universe.id).galaxies).toHaveLength(2);
  expect(database.records.get(universe.id).systems).toHaveLength(4);
});

test("renameUniverse, renameGalaxy and renameSystem trim names, preserve system graph data and emit hierarchy.updated", async () => {
  const { database, universe, cookie, request, credentials } = await accessFixture();
  const events = [];
  const notify = async (event) => { events.push(event); };

  const { data: created } = await (await createGalaxy(database, named(cookie, "One"), universe.id)).json();
  const { data: extra } = await (await createSystem(database, named(cookie, "Map"), created.galaxy.id)).json();
  const record = database.records.get(universe.id);
  const stars = [{ id: "star-1", name: "Vega", galaxyId: created.galaxy.id, systemId: extra.system.id, position: { x: 1, y: 2 } }];
  record.systems = record.systems.map((system) => (system._id === extra.system.id
    ? { ...system, revision: 2, stars, connections: [], starCount: 1, connectionCount: 0 }
    : system));

  const universeRes = await renameUniverse(database, patchNamed(cookie, "  Atlas  "), universe.id, notify);
  expect(universeRes.status).toBe(200);
  expect(await universeRes.json()).toEqual({
    data: { universe: { ...universe, name: "Atlas" } },
  });

  const galaxyRes = await renameGalaxy(database, patchNamed(cookie, "  Research  "), created.galaxy.id, notify);
  expect(galaxyRes.status).toBe(200);
  expect(await galaxyRes.json()).toEqual({
    data: { galaxy: { ...created.galaxy, name: "Research" } },
  });

  const systemRes = await renameSystem(database, patchNamed(cookie, "  Core Map  "), extra.system.id, notify);
  expect(systemRes.status).toBe(200);
  expect(await systemRes.json()).toEqual({
    data: { system: { ...extra.system, name: "Core Map" } },
  });

  const defaultRes = await renameSystem(database, patchNamed(cookie, "  Main Hub  "), created.system.id, notify);
  expect(defaultRes.status).toBe(200);
  expect(await defaultRes.json()).toEqual({
    data: { system: { ...created.system, name: "Main Hub", isDefault: true } },
  });

  const saved = database.records.get(universe.id);
  const savedExtra = saved.systems.find((system) => system._id === extra.system.id);
  expect(savedExtra.name).toBe("Core Map");
  expect(savedExtra.revision).toBe(2);
  expect(savedExtra.stars).toEqual(stars);
  expect(savedExtra.connections).toEqual([]);
  expect(savedExtra.starCount).toBe(1);
  expect(savedExtra.connectionCount).toBe(0);
  expect(savedExtra.isDefault).toBe(false);
  expect(saved.systems.find((system) => system._id === created.system.id).isDefault).toBe(true);
  expect(events).toEqual([
    { type: "hierarchy.updated", universeId: universe.id },
    { type: "hierarchy.updated", universeId: universe.id },
    { type: "hierarchy.updated", universeId: universe.id },
    { type: "hierarchy.updated", universeId: universe.id },
  ]);

  const viewer = await joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  });
  const read = await (await readUniverse(database, apiRequest("/api/example", { cookie: sessionCookiePair(viewer) }), universe.id)).json();
  expect(read.data.universe.name).toBe("Atlas");
  expect(read.data.galaxies[0].name).toBe("Research");
  expect(read.data.systems.map((system) => system.name)).toEqual(["Main Hub", "Core Map"]);
});

test("unchanged rename returns 200 without bumping writeFence or emitting hierarchy.updated", async () => {
  const { database, universe, cookie } = await accessFixture();
  const { data: created } = await (await createGalaxy(database, named(cookie, "One"), universe.id)).json();
  const events = [];
  const notify = async (event) => { events.push(event); };
  const before = structuredClone(database.records.get(universe.id));

  const universeRes = await renameUniverse(database, patchNamed(cookie, `  ${universe.name}  `), universe.id, notify);
  expect(universeRes.status).toBe(200);
  expect(await universeRes.json()).toEqual({ data: { universe } });

  const galaxyRes = await renameGalaxy(database, patchNamed(cookie, " One "), created.galaxy.id, notify);
  expect(galaxyRes.status).toBe(200);
  expect(await galaxyRes.json()).toEqual({ data: { galaxy: created.galaxy } });

  const systemRes = await renameSystem(database, patchNamed(cookie, "General"), created.system.id, notify);
  expect(systemRes.status).toBe(200);
  expect(await systemRes.json()).toEqual({ data: { system: created.system } });

  expect(database.records.get(universe.id)).toEqual(before);
  expect(events).toEqual([]);
});

test("rename endpoints enforce auth, ownership, isolation, input validation and ignore notification errors", async () => {
  const { database, universe, cookie, request, credentials } = await accessFixture();
  const { data: created } = await (await createGalaxy(database, named(cookie, "One"), universe.id)).json();
  const viewer = await joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  });
  const viewerCookie = sessionCookiePair(viewer);
  const other = await accessFixture(database);
  const { data: otherCreated } = await (await createGalaxy(database, named(other.cookie, "Other"), other.universe.id)).json();

  // Unauthenticated (401)
  await expect(renameUniverse(database, patchNamed(undefined, "New"), universe.id)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(renameGalaxy(database, patchNamed(undefined, "New"), created.galaxy.id)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(renameSystem(database, patchNamed(undefined, "New"), created.system.id)).rejects.toMatchObject({ code: "UNAUTHORIZED" });

  // Viewer cannot rename own items (403)
  await expect(renameUniverse(database, patchNamed(viewerCookie, "New"), universe.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(renameGalaxy(database, patchNamed(viewerCookie, "New"), created.galaxy.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(renameSystem(database, patchNamed(viewerCookie, "New"), created.system.id)).rejects.toMatchObject({ code: "FORBIDDEN" });

  // Missing or unrelated IDs return 404 before owner check so viewers cannot probe IDs
  await expect(renameUniverse(database, patchNamed(cookie, "New"), other.universe.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameUniverse(database, patchNamed(viewerCookie, "New"), other.universe.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameGalaxy(database, patchNamed(cookie, "New"), otherCreated.galaxy.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameGalaxy(database, patchNamed(viewerCookie, "New"), otherCreated.galaxy.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameSystem(database, patchNamed(cookie, "New"), otherCreated.system.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameSystem(database, patchNamed(viewerCookie, "New"), otherCreated.system.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameGalaxy(database, patchNamed(cookie, "New"), "missing-galaxy")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(renameSystem(database, patchNamed(cookie, "New"), "missing-system")).rejects.toMatchObject({ code: "NOT_FOUND" });

  // Bad names and extra fields (400)
  for (const name of [" ", null, "x".repeat(121)]) {
    await expect(renameUniverse(database, patchNamed(cookie, name), universe.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(renameGalaxy(database, patchNamed(cookie, name), created.galaxy.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(renameSystem(database, patchNamed(cookie, name), created.system.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  }
  const extraField = () => apiRequest("/api/example", { method: "PATCH", cookie, body: { name: "Valid", extra: true } });
  await expect(renameUniverse(database, extraField(), universe.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  await expect(renameGalaxy(database, extraField(), created.galaxy.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  await expect(renameSystem(database, extraField(), created.system.id)).rejects.toMatchObject({ code: "INVALID_REQUEST" });

  // Throwing notification callback still returns 200 and commits the rename
  const failingNotify = async () => { throw new Error("live hub unavailable"); };
  const originalError = console.error;
  const logged = [];
  console.error = (line) => logged.push(line);
  try {
    expect((await renameUniverse(database, patchNamed(cookie, "Renamed Universe"), universe.id, failingNotify)).status).toBe(200);
    expect((await renameGalaxy(database, patchNamed(cookie, "Renamed Galaxy"), created.galaxy.id, failingNotify)).status).toBe(200);
    expect((await renameSystem(database, patchNamed(cookie, "Renamed System"), created.system.id, failingNotify)).status).toBe(200);
  } finally {
    console.error = originalError;
  }
  expect(logged).toEqual([
    "Zenith hierarchy update notification failed.",
    "Zenith hierarchy update notification failed.",
    "Zenith hierarchy update notification failed.",
  ]);
  const saved = database.records.get(universe.id);
  expect(saved.name).toBe("Renamed Universe");
  expect(saved.galaxies[0].name).toBe("Renamed Galaxy");
  expect(saved.systems[0].name).toBe("Renamed System");
});
