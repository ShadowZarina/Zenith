import { expect, test } from "bun:test";
import { isDomainId, isRevision, isSessionCurrent, normalizeRoomCode, permissionsForRole, projectGalaxy, projectSystemSnapshot, projectUniverse, systemUpdatedEvent } from "./model.js";

test("serialized IDs accept P0 and UUID shapes, room codes normalize and revisions are integral", () => {
  expect(isDomainId("school-general-star-1")).toBe(true);
  expect(isDomainId("cb81a849-86b6-443b-8100-782c0d7c7282")).toBe(true);
  expect(isDomainId("a:b")).toBe(false);
  expect(normalizeRoomCode("  abcd123456ef ")).toBe("ABCD123456EF");
  expect(normalizeRoomCode("bad-code")).toBeNull();
  expect(isRevision(0)).toBe(true);
  for (const invalid of [-1, 0.5, "1", Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(isRevision(invalid)).toBe(false);
});

test("permissions and current sessions fail closed for lifecycle, role, version and expiry", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const universe = { _id: "universe", state: "active", credentials: { owner: { verifier: "sentinel", version: 2 }, viewer: { verifier: null, version: 2 } } };
  const session = { universeId: "universe", role: "owner", credentialVersion: 2, revokedAt: null, expiresAt: new Date(now.getTime() + 1) };
  expect(permissionsForRole("owner")).toEqual({ canEdit: true, canManageAccess: true });
  for (const role of ["viewer", "editor", "sandbox", undefined]) expect(permissionsForRole(role)).toEqual({ canEdit: false, canManageAccess: false });
  expect(isSessionCurrent(session, universe, now)).toBe(true);
  for (const change of [{ universeId: "other" }, { role: "editor" }, { role: "viewer" }, { credentialVersion: 1 }, { expiresAt: now }, { revokedAt: now }]) {
    expect(isSessionCurrent({ ...session, ...change }, universe, now)).toBe(false);
  }
  expect(isSessionCurrent(session, { ...universe, state: "deleting" }, now)).toBe(false);
});

test("public projections preserve hierarchy and graph shape while excluding private fields", () => {
  const universe = projectUniverse({ _id: "universe", name: "Demo", roomCode: "AABBCCDDEEFF", credentials: { owner: "private" }, state: "active" });
  expect(universe).toEqual({ id: "universe", name: "Demo", roomCode: "AABBCCDDEEFF" });
  expect(projectGalaxy({ _id: "galaxy", name: "School", universeId: "universe", private: true })).toEqual({ id: "galaxy", name: "School", universeId: "universe" });
  const system = projectSystemSnapshot({
    _id: "system", name: "General", galaxyId: "galaxy", universeId: "universe", isDefault: true, revision: 2, private: true,
    stars: [{ id: "star", name: "Star", galaxyId: "galaxy", systemId: "system", position: { x: 1, y: 2, hidden: true }, private: true }],
    connections: [],
  });
  expect(system).toEqual({ system: { id: "system", name: "General", galaxyId: "galaxy", universeId: "universe", isDefault: true }, revision: 2,
    graph: { stars: [{ id: "star", name: "Star", galaxyId: "galaxy", systemId: "system", position: { x: 1, y: 2 } }], connections: [] } });
  expect(systemUpdatedEvent("universe", "system", 2)).toEqual({ type: "system.updated", universeId: "universe", systemId: "system", revision: 2 });
});
