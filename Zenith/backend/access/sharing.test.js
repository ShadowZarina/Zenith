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
  expect(await revoked.json()).toEqual({ data: { role: "viewer", action: "revoke" } });
  await expect(join(data.viewerKey)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(viewer(current)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const stored = database.records.get(universe.id);
  expect(stored.credentials.viewer).toEqual({ version: 3, verifier: null });
  expect(stored.credentials.owner.version).toBe(1);
  expect(stored.sessions).toHaveLength(1);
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
