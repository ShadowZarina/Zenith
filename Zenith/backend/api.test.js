import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createApiHandler } from "./api.js";
import { apiRequest, origin, sessionCookiePair } from "./testing/access-fixtures.js";
import { memoryDatabase } from "./testing/memory-database.js";
import { resumeDeletions } from "./universes/deletion-service.js";

const createPath = "/api/universes";
const current = "/api/sessions/current";
const input = { creationAttemptId: randomUUID(), name: "First", recovery: { kind: "code" } };

function setup() {
  const database = memoryDatabase();
  const handle = createApiHandler({ allowedOrigins: [origin], isDatabaseReady: () => true, getDatabase: () => database });
  const send = (path, options) => handle(apiRequest(path, options), "127.0.0.1");
  return { database, send };
}

test("create, exchange both keys, reopen, isolate and revoke through the mounted routes", async () => {
  const { database, send } = setup();
  const created = await send(createPath, { method: "POST", body: input });
  expect(created.status).toBe(201);
  const firstCookie = sessionCookiePair(created);
  const { data: { universe, credentials } } = await created.json();
  const path = createPath + "/" + universe.id;
  const cookies = [];
  for (const role of ["owner", "viewer"]) {
    const joined = await send("/api/sessions", {
      method: "POST", body: { roomCode: universe.roomCode, role, key: credentials[role + "Key"] },
    });
    expect(joined.status).toBe(200);
    const cookie = sessionCookiePair(joined);
    cookies.push(cookie);
    const restored = await send(current, { cookie });
    const { data } = await restored.json();
    expect(data).toEqual({ universe, role, permissions: { canEdit: role === "owner", canManageAccess: role === "owner" } });
    const read = await send(path, { cookie });
    expect(await read.json()).toEqual({ data: { ...data, galaxies: [], systems: [] } });
  }
  const second = await send(createPath, { method: "POST", body: { ...input, creationAttemptId: randomUUID() } });
  expect((await send(path, { cookie: sessionCookiePair(second) })).status).toBe(404);
  expect((await send(path)).status).toBe(401);
  const logout = await send(current, { method: "DELETE", cookie: cookies[0] });
  expect(logout.status).toBe(200);
  expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  expect((await send(current, { cookie: cookies[0] })).status).toBe(401);
  expect((await send(current, { cookie: firstCookie })).status).toBe(200);
  expect((await send(current, { cookie: cookies[1] })).status).toBe(200);
  expect(database.records.size).toBe(2);
});

test("every mounted mutation checks CSRF and a blocked attempt never changes storage", async () => {
  const { database, send } = setup();
  for (const [path, method] of [[createPath, "POST"], ["/api/sessions", "POST"], [current, "DELETE"]]) {
    for (const headers of [{ Origin: "https://attacker.example" }, { "X-Zenith-Request": "0" }]) {
      expect((await send(path, { method, headers })).status).toBe(403);
    }
  }
  expect(database.records.size).toBe(0);
  for (let i = 0; i < 5; i++) {
    const response = await send(createPath, { method: "POST", body: { ...input, creationAttemptId: randomUUID() } });
    expect(response.status).toBe(201);
  }
  const blocked = await send(createPath, { method: "POST", body: input, headers: { "X-Forwarded-For": "192.0.2.2" } });
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(database.records.size).toBe(5);
});

test("health is independent of product indexes and failed readiness can recover", async () => {
  const { database, send } = setup();
  const original = database.universes.listIndexes;
  database.universes.listIndexes = () => ({ toArray: async () => [] });
  expect((await send("/api/health")).status).toBe(200);
  const response = await send(createPath, { method: "POST", body: input });
  expect(response.status).toBe(503);
  expect(database.records.size).toBe(0);
  database.universes.listIndexes = original;
  expect((await send(createPath, { method: "POST", body: input })).status).toBe(201);
  const duplicate = await send(createPath, { method: "POST", body: input });
  expect(duplicate.status).toBe(409);
  expect(duplicate.headers.get("set-cookie")).toBeNull();
});

test("unknown paths and unsupported methods fail before product access", async () => {
  const { send } = setup();
  expect((await send("/api/unknown")).status).toBe(404);
  const response = await send(current, { method: "POST" });
  expect(response.status).toBe(405);
  expect(response.headers.get("allow")).toBe("GET, DELETE");
});

test("mounted recovery, viewer management and deletion use the same mutation guards", async () => {
  const { database, send } = setup();
  const created = await send(createPath, { method: "POST", body: input });
  const cookie = sessionCookiePair(created);
  const { data: { universe, credentials } } = await created.json();
  const path = createPath + "/" + universe.id;
  const recovery = { roomCode: universe.roomCode, recovery: credentials.recovery, newRecovery: { kind: "code" } };
  const sharing = { role: "viewer", action: "rotate" };
  for (const [url, method, body] of [
    [createPath + "/recovery", "POST", recovery],
    [path + "/keys/rotate", "POST", sharing],
    [path, "DELETE", undefined],
  ]) {
    expect((await send(url, { method, cookie, body, headers: { Origin: "null" } })).status).toBe(403);
  }
  expect(database.records.get(universe.id).writeFence).toBe(0);
  const recovered = await send(createPath + "/recovery", { method: "POST", body: recovery });
  expect(recovered.status).toBe(200);
  expect((await send(createPath + "/recovery", { method: "POST", body: recovery })).status).toBe(401);
  const replacement = sessionCookiePair(recovered);
  expect((await send(path + "/keys/rotate", { method: "POST", cookie, body: sharing })).status).toBe(401);
  const rotated = await send(path + "/keys/rotate", { method: "POST", cookie: replacement, body: sharing });
  const { data } = await rotated.json();
  const viewer = await send("/api/sessions", {
    method: "POST", body: { roomCode: universe.roomCode, role: "viewer", key: data.viewerKey },
  });
  expect((await send(path, { method: "DELETE", cookie: sessionCookiePair(viewer) })).status).toBe(403);
  expect((await send(path, { method: "DELETE", cookie: replacement, body: {} })).status).toBe(400);
  expect((await send(path, { method: "DELETE", cookie: replacement })).status).toBe(202);
  expect((await send(path, { cookie: sessionCookiePair(viewer) })).status).toBe(401);
});

async function graphFixture() {
  const { database, send } = setup();
  const created = await send(createPath, { method: "POST", body: input });
  const cookie = sessionCookiePair(created);
  const { data: { universe, credentials } } = await created.json();
  const path = createPath + "/" + universe.id;
  const galaxy = await send(path + "/galaxies", { method: "POST", cookie, body: { name: "School" } });
  const { data: { system } } = await galaxy.json();
  const systemPath = "/api/systems/" + system.id;
  const body = {
    expectedRevision: 0,
    stars: [{ id: "star", name: "Library", galaxyId: system.galaxyId, systemId: system.id, position: { x: 2, y: 3 } }],
    connections: [],
  };
  const join = async (role) => sessionCookiePair(await send("/api/sessions", {
    method: "POST", body: { roomCode: universe.roomCode, role, key: credentials[role + "Key"] },
  }));
  const save = (session, draft = body) => send(systemPath + "/graph", { method: "PUT", cookie: session, body: draft });
  return { database, send, universe, path, cookie, credentials, systemPath, body, join, save };
}

test("mounted graph writes survive a fresh owner session and stay read-only for viewers", async () => {
  const { send, path, cookie, systemPath, body, join, save } = await graphFixture();
  const saved = await save(cookie);
  expect(saved.status).toBe(200);
  const snapshot = await saved.json();
  const owner = await join("owner");
  const viewer = await join("viewer");
  for (const session of [owner, viewer]) {
    expect(await (await send(systemPath, { cookie: session })).json()).toEqual(snapshot);
    const { data } = await (await send(path, { cookie: session })).json();
    expect(data.systems).toEqual([{
      ...snapshot.data.system, revision: 1, starCount: 1, connectionCount: 0,
    }]);
    expect(data.systems[0].stars).toBeUndefined();
    expect(data.systems[0].connections).toBeUndefined();
  }
  expect((await save(viewer)).status).toBe(403);
  const stale = await save(owner);
  expect(stale.status).toBe(409);
  expect((await stale.json()).error).toMatchObject({ code: "REVISION_CONFLICT", details: { currentRevision: 1 } });
  for (const [url, method] of [[path + "/galaxies", "POST"], ["/api/galaxies/" + snapshot.data.system.galaxyId + "/systems", "POST"],
    [systemPath + "/graph", "PUT"]]) {
    const denied = await send(url, { cookie, method, body, headers: { "X-Zenith-Request": "0" } });
    expect(denied.status).toBe(403);
  }
  const tooLarge = await save(cookie, { ...body, extra: "x".repeat(1024 * 1024) });
  expect(tooLarge.status).toBe(413);
  expect(await (await send(systemPath, { cookie })).json()).toEqual(snapshot);
});

test("deletion wins against an in-flight graph write and cleanup can resume after interruption", async () => {
  const { database, send, path, cookie, credentials, universe, join, save } = await graphFixture();
  const viewer = await join("viewer");
  const other = await send(createPath, { method: "POST", body: { ...input, creationAttemptId: randomUUID() } });
  const otherCookie = sessionCookiePair(other);
  const updateOne = database.universes.updateOne;
  database.universes.updateOne = async (...args) => {
    database.universes.updateOne = updateOne;
    const removed = await send(path, { method: "DELETE", cookie });
    expect(removed.status).toBe(202);
    return updateOne(...args);
  };
  expect((await save(cookie)).status).toBe(401);
  expect(database.records.get(universe.id).systems[0].revision).toBe(0);
  expect((await send(current, { cookie: viewer })).status).toBe(401);
  const deleteOne = database.universes.deleteOne;
  const logged = [];
  const originalError = console.error;
  database.universes.deleteOne = async () => { throw new Error("interrupted"); };
  console.error = (line) => logged.push(line);
  try {
    await resumeDeletions(database);
  } finally {
    console.error = originalError;
  }
  expect(logged.map((line) => JSON.parse(line))).toEqual([
    { event: "deletion.item_failed", universeId: universe.id },
  ]);
  expect(database.records.get(universe.id).state).toBe("deleting");
  database.universes.deleteOne = deleteOne;
  await resumeDeletions(database);
  await resumeDeletions(database);
  expect(database.records.size).toBe(1);
  expect(database.records.has(universe.id)).toBe(false);
  expect((await send(current, { cookie: otherCookie })).status).toBe(200);
  expect((await send("/api/universes/recovery", { method: "POST", body: {
    roomCode: universe.roomCode, recovery: credentials.recovery, newRecovery: { kind: "code" },
  } })).status).toBe(401);
});

test("mounted public viewer access supports keyless join and mode transitions", async () => {
  const { send } = setup();
  const created = await send(createPath, {
    method: "POST", body: { ...input, creationAttemptId: randomUUID(), viewerAccess: "public" },
  });
  expect(created.status).toBe(201);
  const ownerCookie = sessionCookiePair(created);
  const { data: { universe, credentials } } = await created.json();
  expect(universe.viewerAccess).toBe("public");
  expect(credentials.viewerKey).toBeNull();
  expect(credentials.ownerKey).toMatch(/^[A-Za-z0-9_-]{22}$/);

  const pubViewer = await send("/api/sessions", {
    method: "POST", body: { roomCode: universe.roomCode, role: "viewer" },
  });
  expect(pubViewer.status).toBe(200);
  const pubCookie = sessionCookiePair(pubViewer);
  expect((await send(current, { cookie: pubCookie })).status).toBe(200);

  const rotate = await send(createPath + "/" + universe.id + "/keys/rotate", {
    method: "POST", cookie: ownerCookie, body: { role: "viewer", action: "rotate" },
  });
  expect(rotate.status).toBe(200);
  const { data: rotated } = await rotate.json();
  expect(rotated.viewerAccess).toBe("key");
  expect(rotated.viewerKey).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect((await send(current, { cookie: pubCookie })).status).toBe(401);
  expect((await send("/api/sessions", {
    method: "POST", body: { roomCode: universe.roomCode, role: "viewer" },
  })).status).toBe(401);
  expect((await send("/api/sessions", {
    method: "POST", body: { roomCode: universe.roomCode, role: "viewer", key: rotated.viewerKey },
  })).status).toBe(200);
});
