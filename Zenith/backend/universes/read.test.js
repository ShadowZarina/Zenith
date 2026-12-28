import { expect, test } from "bun:test";
import { joinUniverse } from "../access/join.js";
import { HIERARCHY_METADATA_PROJECTION, METADATA_ONLY_PROJECTION } from "../access/session-repository.js";
import { saveSystem } from "../graph/save-system.js";
import { createGalaxy } from "../hierarchy/create-galaxy.js";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { readCurrentSession, readUniverse } from "./read.js";

test("current session and authorized universe reads expose only public data and use targeted projections", async () => {
  const { database, universe, cookie, credentials, request } = await accessFixture();
  const viewer = await joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey });
  const projections = [];
  const originalFindOne = database.universes.findOne;
  database.universes.findOne = (filter, options) => {
    projections.push(options?.projection);
    return originalFindOne(filter, options);
  };
  for (const [role, session] of [["owner", cookie], ["viewer", sessionCookiePair(viewer)]]) {
    const incoming = apiRequest("/api/sessions/current", { cookie: session });
    const data = { universe, role, permissions: { canEdit: role === "owner", canManageAccess: role === "owner" } };
    const current = await readCurrentSession(database, incoming);
    expect(await current.json()).toEqual({ data });
    expect(current.headers.get("set-cookie")).toBeNull();
    const details = await readUniverse(database, incoming, universe.id);
    expect(await details.json()).toEqual({ data: { ...data, galaxies: [], systems: [] } });
  }
  expect(projections).toEqual([
    METADATA_ONLY_PROJECTION,
    HIERARCHY_METADATA_PROJECTION,
    METADATA_ONLY_PROJECTION,
    HIERARCHY_METADATA_PROJECTION,
  ]);
});

test("universe reads return revision and counts without loading star or connection arrays", async () => {
  const { database, universe, cookie } = await accessFixture();
  const { data: { galaxy, system } } = await (await createGalaxy(
    database, apiRequest("/api/example", { method: "POST", cookie, body: { name: "Maps" } }), universe.id,
  )).json();
  await saveSystem(database, apiRequest("/api/example", {
    method: "PUT", cookie, body: {
      expectedRevision: 0,
      stars: [
        { id: "a", name: "A", galaxyId: galaxy.id, systemId: system.id, position: { x: 0, y: 0 } },
        { id: "b", name: "B", galaxyId: galaxy.id, systemId: system.id, position: { x: 1, y: 1 } },
      ],
      connections: [{ id: "c", source: "a", target: "b", tags: [] }],
    },
  }), system.id);
  const projections = [];
  const originalFindOne = database.universes.findOne;
  database.universes.findOne = (filter, options) => {
    projections.push(options?.projection);
    return originalFindOne(filter, options);
  };
  const { data } = await (await readUniverse(
    database, apiRequest("/api/universes/" + universe.id, { cookie }), universe.id,
  )).json();
  expect(data.systems).toEqual([{
    ...system, revision: 1, starCount: 2, connectionCount: 1,
  }]);
  expect(data.systems[0].stars).toBeUndefined();
  expect(data.systems[0].connections).toBeUndefined();
  expect(projections).toEqual([HIERARCHY_METADATA_PROJECTION]);
});

test("legacy populated systems missing stored counts trigger one full fallback read for exact counts", async () => {
  const { database, universe, cookie } = await accessFixture();
  const { data: { galaxy, system } } = await (await createGalaxy(
    database, apiRequest("/api/example", { method: "POST", cookie, body: { name: "Legacy" } }), universe.id,
  )).json();
  const stored = database.records.get(universe.id);
  stored.systems[0] = {
    ...stored.systems[0],
    revision: 1,
    stars: [
      { id: "a", name: "A", galaxyId: galaxy.id, systemId: system.id, position: { x: 0, y: 0 } },
      { id: "b", name: "B", galaxyId: galaxy.id, systemId: system.id, position: { x: 1, y: 1 } },
    ],
    connections: [{ id: "c", source: "a", target: "b", tags: [] }],
  };
  delete stored.systems[0].starCount;
  delete stored.systems[0].connectionCount;

  const projections = [];
  const originalFindOne = database.universes.findOne;
  database.universes.findOne = (filter, options) => {
    projections.push(options?.projection);
    return originalFindOne(filter, options);
  };
  const { data } = await (await readUniverse(
    database, apiRequest("/api/universes/" + universe.id, { cookie }), universe.id,
  )).json();
  expect(data.systems).toEqual([{
    ...system, revision: 1, starCount: 2, connectionCount: 1,
  }]);
  expect(projections).toEqual([HIERARCHY_METADATA_PROJECTION, undefined]);
});

test("unrelated universes are hidden and a missing or expired grant is unauthorized", async () => {
  const { database, universe, cookie } = await accessFixture();
  const other = await accessFixture(database);
  const incoming = apiRequest("/api/sessions/current", { cookie });
  await expect(readUniverse(database, incoming, other.universe.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(readUniverse(database, apiRequest("/api/universes"), universe.id)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  database.records.get(universe.id).sessions[0].expiresAt = new Date(0);
  await expect(readCurrentSession(database, incoming)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
});
