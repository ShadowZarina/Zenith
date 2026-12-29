import { expect, test } from "bun:test";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { requireSession } from "./authorization.js";
import { joinUniverse } from "./join.js";
import { changeViewerAccess } from "./sharing.js";

function change(database, universe, cookie, action) {
  const request = apiRequest("/api/universes/" + universe.id + "/keys/rotate", {
    method: "POST", cookie, body: { role: "viewer", action },
  });
  return changeViewerAccess(database, request, universe.id);
}

test("rotation and revocation invalidate only viewer credentials and grants", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const join = (key) => joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key });
  const old = await join(credentials.viewerKey);
  const rotated = await change(database, universe, cookie, "rotate");
  const { data } = await rotated.json();
  expect(data.viewerKey).not.toBe(credentials.viewerKey);
  await expect(join(credentials.viewerKey)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const current = await join(data.viewerKey);
  const viewer = (response) => requireSession(database, apiRequest("/api/sessions/current", { cookie: sessionCookiePair(response) }));
  await expect(viewer(old)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect((await viewer(current)).session.role).toBe("viewer");
  const revoked = await change(database, universe, cookie, "revoke");
  expect(await revoked.json()).toEqual({ data: { role: "viewer", action: "revoke", viewerAccess: "off" } });
  await expect(join(data.viewerKey)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(viewer(current)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const stored = database.records.get(universe.id);
  expect(stored.viewerAccess).toBe("off");
  expect(stored.credentials.viewer).toEqual({ version: 3, verifier: null });
  expect(stored.credentials.owner.version).toBe(1);
  expect(stored.sessions).toHaveLength(1);
});

test("key, public, revoke and rotate transitions each bump viewer version and invalidate prior viewer sessions", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const join = (key) => joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key });
  const viewer = (response) => requireSession(database, apiRequest("/api/sessions/current", { cookie: sessionCookiePair(response) }));
  const keyed = await join(credentials.viewerKey);

  const madePublic = await (await change(database, universe, cookie, "public")).json();
  expect(madePublic).toEqual({ data: { role: "viewer", action: "public", viewerAccess: "public" } });
  await expect(viewer(keyed)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(join(credentials.viewerKey)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const pubSession = await join("");
  expect((await viewer(pubSession)).session.role).toBe("viewer");

  const revoked = await (await change(database, universe, cookie, "revoke")).json();
  expect(revoked).toEqual({ data: { role: "viewer", action: "revoke", viewerAccess: "off" } });
  await expect(viewer(pubSession)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(join("")).rejects.toMatchObject({ code: "UNAUTHORIZED" });

  const rotated = await (await change(database, universe, cookie, "rotate")).json();
  expect(rotated.data.viewerAccess).toBe("key");
  expect(rotated.data.viewerKey).toMatch(/^[A-Za-z0-9_-]{22}$/);
  await expect(join("")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const newKeyed = await join(rotated.data.viewerKey);
  expect((await viewer(newKeyed)).session.role).toBe("viewer");
  const stored = database.records.get(universe.id);
  expect(stored.viewerAccess).toBe("key");
  expect(stored.credentials.viewer.version).toBe(4);
  expect((await requireSession(database, apiRequest("/api/sessions/current", { cookie }))).session.role).toBe("owner");
});

test("viewers and unrelated owners cannot rotate keys and version counters never wrap", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const viewer = await joinUniverse(database, request, { roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey });
  const other = await accessFixture(database);
  await expect(change(database, universe, sessionCookiePair(viewer), "rotate")).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(change(database, universe, other.cookie, "revoke")).rejects.toMatchObject({ code: "NOT_FOUND" });
  const stored = database.records.get(universe.id);
  stored.credentials.viewer.version = Number.MAX_SAFE_INTEGER;
  await expect(change(database, universe, cookie, "revoke")).rejects.toMatchObject({ code: "CONFLICT" });
  expect(stored.writeFence).toBe(1);
});
