import { expect, test } from "bun:test";
import { accessFixture, sessionCookiePair } from "../testing/access-fixtures.js";
import { joinUniverse } from "./join.js";

test("independent devices can join with the same owner key and with a viewer key", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const cookies = new Set([cookie]);
  for (const role of ["owner", "owner", "viewer"]) {
    const key = credentials[role + "Key"];
    const response = await joinUniverse(database, request, { roomCode: universe.roomCode, role, key });
    cookies.add(sessionCookiePair(response));
    expect(await response.json()).toEqual({
      data: { universe, role, permissions: { canEdit: role === "owner", canManageAccess: role === "owner" } },
    });
  }
  expect(cookies.size).toBe(4);
  expect(database.records.get(universe.id).sessions).toHaveLength(4);
});

test("unknown rooms, wrong roles, keys and deleting rooms receive the same denial", async () => {
  const { database, request, credentials, universe } = await accessFixture();
  const input = { roomCode: universe.roomCode, role: "owner", key: credentials.ownerKey };
  for (const invalid of [{ roomCode: "ZZZZZZ" }, { role: "viewer" }, { key: credentials.viewerKey }]) {
    await expect(joinUniverse(database, request, { ...input, ...invalid })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  }
  database.records.get(universe.id).state = "deleting";
  await expect(joinUniverse(database, request, input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect(database.records.get(universe.id).sessions).toHaveLength(1);
});

test("a fence miss reloads the room and rejects a concurrently revoked key", async () => {
  const { database, request, credentials, universe } = await accessFixture();
  const record = database.records.get(universe.id);
  database.universes.replaceOne = async () => {
    record.writeFence++;
    record.credentials.viewer = { version: 2, verifier: null };
    return { matchedCount: 0 };
  };
  await expect(joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect(record.sessions).toHaveLength(1);
});

test("racing joins preserve both grants and repeated fence misses stop at three writes", async () => {
  const { database, request, credentials, universe } = await accessFixture();
  const input = { roomCode: universe.roomCode, role: "owner", key: credentials.ownerKey };
  await Promise.all([joinUniverse(database, request, input), joinUniverse(database, request, input)]);
  expect(database.records.get(universe.id).sessions).toHaveLength(3);
  let writes = 0;
  database.universes.replaceOne = async () => {
    writes++;
    return { matchedCount: 0 };
  };
  await expect(joinUniverse(database, request, input)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(writes).toBe(3);
});

test("public universes accept keyless viewer joins and reject stale keys, and off mode denies viewers", async () => {
  const { database, request, credentials, universe } = await accessFixture();
  const record = database.records.get(universe.id);
  record.viewerAccess = "public";
  record.credentials.viewer = { verifier: null, version: 2 };
  const joined = await joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key: "" });
  expect(joined.status).toBe(200);
  expect(await joined.json()).toEqual({
    data: { universe: { ...universe, viewerAccess: "public" }, role: "viewer", permissions: { canEdit: false, canManageAccess: false } },
  });
  await expect(joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const afterJoin = database.records.get(universe.id);
  afterJoin.viewerAccess = "off";
  afterJoin.credentials.viewer = { verifier: null, version: 3 };
  await expect(joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key: "" }))
    .rejects.toMatchObject({ code: "UNAUTHORIZED" });
});
