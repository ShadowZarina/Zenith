import { expect, test } from "bun:test";
import { currentSessionGrants, findCurrentSession, isDomainId, isRevision, isSessionCurrent, isStarColor, normalizeRoomCode, permissionsForRole, projectGalaxy, projectSystemSnapshot, projectUniverse, ROOM_CODE_ALPHABET, starColors, systemUpdatedEvent, UNIVERSE_SCHEMA_VERSION, viewerAccessModes } from "./model.js";

test("serialized IDs accept P0 and UUID shapes, room codes normalize and revisions are integral", () => {
  expect(isDomainId("school-general-star-1")).toBe(true);
  expect(isDomainId("cb81a849-86b6-443b-8100-782c0d7c7282")).toBe(true);
  expect(isDomainId("a:b")).toBe(false);
  expect(ROOM_CODE_ALPHABET).toBe("ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
  expect(ROOM_CODE_ALPHABET).toHaveLength(32);
  expect(/[0O1I]/.test(ROOM_CODE_ALPHABET)).toBe(false);
  expect(viewerAccessModes).toEqual({ key: "key", public: "public", off: "off" });
  expect(normalizeRoomCode("  abc234 ")).toBe("ABC234");
  for (const bad of ["bad-code", "ABCD123456EF", "ABC-234", "0BCDEF", "OBCDEF", "1BCDEF", "IBCDEF", "ABCDE", "ABCDEFG"]) {
    expect(normalizeRoomCode(bad)).toBeNull();
  }
  expect(isRevision(0)).toBe(true);
  for (const invalid of [-1, 0.5, "1", Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(isRevision(invalid)).toBe(false);
  expect(starColors).toEqual(["iris", "sky", "rose", "sage", "gold"]);
  for (const color of starColors) expect(isStarColor(color)).toBe(true);
  for (const invalidColor of ["", "violet", "IRIS", " iris ", null, undefined, 42, {}]) {
    expect(isStarColor(invalidColor)).toBe(false);
  }
});

test("permissions and current sessions fail closed for lifecycle, role, version and expiry", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const session = { _id: "session", tokenVerifier: "a".repeat(64), universeId: "universe", role: "owner", credentialVersion: 2, revokedAt: null, expiresAt: new Date(now.getTime() + 1) };
  const universe = { _id: "universe", schemaVersion: UNIVERSE_SCHEMA_VERSION, state: "active", viewerAccess: "key", credentials: { owner: { verifier: "sentinel", version: 2 }, viewer: { verifier: null, version: 2 } }, sessions: [session] };
  expect(permissionsForRole("owner")).toEqual({ canEdit: true, canManageAccess: true });
  for (const role of ["viewer", "editor", "sandbox", undefined]) expect(permissionsForRole(role)).toEqual({ canEdit: false, canManageAccess: false });
  expect(isSessionCurrent(session, universe, now)).toBe(true);
  for (const change of [{ universeId: "other" }, { role: "editor" }, { role: "viewer" }, { credentialVersion: 1 }, { expiresAt: now }, { revokedAt: now }]) {
    expect(isSessionCurrent({ ...session, ...change }, universe, now)).toBe(false);
  }
  const viewerSession = { ...session, role: "viewer" };
  expect(isSessionCurrent(viewerSession, { ...universe, viewerAccess: "public", sessions: [viewerSession] }, now)).toBe(true);
  expect(isSessionCurrent({ ...viewerSession, credentialVersion: 1 }, { ...universe, viewerAccess: "public", sessions: [{ ...viewerSession, credentialVersion: 1 }] }, now)).toBe(false);
  expect(isSessionCurrent(viewerSession, { ...universe, viewerAccess: "off", sessions: [viewerSession] }, now)).toBe(false);
  expect(isSessionCurrent(viewerSession, { ...universe, viewerAccess: undefined, sessions: [viewerSession] }, now)).toBe(false);
  expect(isSessionCurrent(viewerSession, { ...universe, viewerAccess: "key", credentials: { ...universe.credentials, viewer: { verifier: "sentinel", version: 2 } }, sessions: [viewerSession] }, now)).toBe(true);
  expect(isSessionCurrent(session, { ...universe, state: "deleting" }, now)).toBe(false);
  expect(isSessionCurrent(session, { ...universe, sessions: [] }, now)).toBe(false);
  expect(findCurrentSession(universe, session.tokenVerifier, now)).toBe(session);
  expect(findCurrentSession(universe, "b".repeat(64), now)).toBeNull();
  expect(currentSessionGrants(universe, now)).toEqual([session]);
  expect(currentSessionGrants(universe, new Date(now.getTime() + 1))).toEqual([]);
});

test("public projections preserve hierarchy and graph shape while excluding private fields", () => {
  const universe = projectUniverse({ _id: "universe", name: "Demo", roomCode: "ABCDEF", viewerAccess: "public", credentials: { owner: "private" }, state: "active" });
  expect(universe).toEqual({ id: "universe", name: "Demo", roomCode: "ABCDEF", viewerAccess: "public" });
  expect(projectGalaxy({ _id: "galaxy", name: "School", universeId: "universe", private: true })).toEqual({ id: "galaxy", name: "School", universeId: "universe" });
  const system = projectSystemSnapshot({
    _id: "system", name: "General", galaxyId: "galaxy", universeId: "universe", isDefault: true, revision: 2, private: true,
    stars: [
      { id: "star", name: "Star", galaxyId: "galaxy", systemId: "system", position: { x: 1, y: 2, hidden: true }, private: true },
      { id: "star-2", name: "Colored Star", galaxyId: "galaxy", systemId: "system", position: { x: 3, y: 4 }, color: "rose", description: "Note", tags: ["core"] },
    ],
    connections: [],
  });
  expect(system).toEqual({
    system: { id: "system", name: "General", galaxyId: "galaxy", universeId: "universe", isDefault: true },
    revision: 2,
    graph: {
      stars: [
        { id: "star", name: "Star", galaxyId: "galaxy", systemId: "system", position: { x: 1, y: 2 } },
        { id: "star-2", name: "Colored Star", galaxyId: "galaxy", systemId: "system", position: { x: 3, y: 4 }, color: "rose", description: "Note", tags: ["core"] },
      ],
      connections: [],
    },
  });
  expect("color" in system.graph.stars[0]).toBe(false);
  expect(systemUpdatedEvent("universe", "system", 2)).toEqual({ type: "system.updated", universeId: "universe", systemId: "system", revision: 2 });
});
