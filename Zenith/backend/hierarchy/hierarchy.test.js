import { expect, test } from "bun:test";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { joinUniverse } from "../access/join.js";
import { readUniverse } from "../universes/read.js";
import { createGalaxy } from "./create-galaxy.js";
import { createSystem } from "./create-system.js";

const named = (cookie, name) => apiRequest("/api/example", { method: "POST", cookie, body: { name } });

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
