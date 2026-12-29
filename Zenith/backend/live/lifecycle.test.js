import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createApiHandler } from "../api.js";
import { roles } from "../contracts/model.js";
import { apiRequest, origin, sessionCookiePair } from "../testing/access-fixtures.js";
import { memoryDatabase } from "../testing/memory-database.js";
import { WS_CLOSE_CODES, WS_CLOSE_REASONS } from "./constants.js";
import { createLiveLifecycle } from "./lifecycle.js";
import { createLiveRegistry } from "./subscriptions.js";

function makeSocket(overrides = {}) {
  return {
    data: {
      socketId: crypto.randomUUID(),
      universeId: "u-1",
      sessionId: "s-1",
      role: roles.owner,
      credentialVersion: 1,
      expiresAt: new Date(Date.now() + 60_000),
      subscribedSystemId: null,
      ...overrides,
    },
    closed: [],
    close(code, reason) { this.closed.push({ code, reason }); },
  };
}

test("targeted close helpers isolate exact sessions, roles, credential versions, and universes", () => {
  const registry = createLiveRegistry();
  const lifecycle = createLiveLifecycle({ registry });

  const u1OwnerV1 = makeSocket({ universeId: "u-1", sessionId: "s-o1", role: roles.owner, credentialVersion: 1 });
  const u1OwnerV2 = makeSocket({ universeId: "u-1", sessionId: "s-o2", role: roles.owner, credentialVersion: 2 });
  const u1Viewer = makeSocket({ universeId: "u-1", sessionId: "s-v1", role: roles.viewer, credentialVersion: 1 });
  const u2Viewer = makeSocket({ universeId: "u-2", sessionId: "s-v2", role: roles.viewer, credentialVersion: 1 });
  for (const ws of [u1OwnerV1, u1OwnerV2, u1Viewer, u2Viewer]) registry.register(ws);

  expect(lifecycle.closeSession("s-o1")).toBe(1);
  expect(u1OwnerV1.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
  expect(u1OwnerV2.closed).toEqual([]);
  expect(u1Viewer.closed).toEqual([]);

  registry.register(u1OwnerV1);
  expect(lifecycle.closeOwnerSessionsBelowVersion("u-1", 2)).toBe(1);
  expect(u1OwnerV1.closed).toHaveLength(2);
  expect(u1OwnerV2.closed).toEqual([]);
  expect(u1Viewer.closed).toEqual([]);

  expect(lifecycle.closeViewerSessions("u-1")).toBe(1);
  expect(u1Viewer.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
  expect(u1OwnerV2.closed).toEqual([]);
  expect(u2Viewer.closed).toEqual([]);

  expect(lifecycle.closeUniverse("u-1")).toBe(1);
  expect(u1OwnerV2.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
  expect(u2Viewer.closed).toEqual([]);
  expect(registry.counts().total).toBe(1);

  expect(lifecycle.closeAll()).toBe(1);
  expect(u2Viewer.closed).toEqual([{ code: 1001, reason: "Server shutting down" }]);
  expect(registry.counts().total).toBe(0);
});

test("sweepExpired closes expired and malformed-expiry sockets with 4401 and tolerates throwing close()", () => {
  const now = new Date("2026-12-29T12:00:00Z");
  const registry = createLiveRegistry();
  const lifecycle = createLiveLifecycle({ registry, getNow: () => now });

  const expired = makeSocket({ expiresAt: new Date(now.getTime()) });
  const throwing = makeSocket({
    expiresAt: new Date(now.getTime() - 1000),
    close() { throw new Error("already destroyed"); },
  });
  const invalid = makeSocket({ expiresAt: null });
  const active = makeSocket({ expiresAt: new Date(now.getTime() + 1000) });
  for (const ws of [expired, throwing, invalid, active]) registry.register(ws);

  expect(lifecycle.sweepExpired(now)).toBe(3);
  expect(expired.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
  expect(invalid.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
  expect(active.closed).toEqual([]);
  expect(registry.hasSocket(throwing)).toBe(false);
  expect(registry.counts().total).toBe(1);
});

test("startExpirySweep periodically sweeps expired sockets until stopped", async () => {
  let current = new Date("2026-12-29T12:00:00Z");
  const registry = createLiveRegistry();
  const lifecycle = createLiveLifecycle({ registry, getNow: () => current });
  const expiring = makeSocket({ expiresAt: new Date(current.getTime() + 10) });
  registry.register(expiring);

  const stop = lifecycle.startExpirySweep(10);
  try {
    current = new Date(current.getTime() + 1000);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(expiring.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
    expect(registry.counts().total).toBe(0);
  } finally {
    stop();
  }
});

test("createApiHandler fires live lifecycle callbacks after commits and survives throwing hooks", async () => {
  const database = memoryDatabase();
  const closedSessions = [];
  const accessChanges = [];
  const deletedUniverses = [];
  let shouldThrow = false;
  const maybeThrow = () => { if (shouldThrow) throw new Error("hook failed"); };

  const handle = createApiHandler({
    allowedOrigins: [origin],
    isDatabaseReady: () => true,
    getDatabase: () => database,
    onSessionClosed: (event) => { closedSessions.push(event); maybeThrow(); },
    onAccessChanged: (event) => { accessChanges.push(event); maybeThrow(); },
    onUniverseDeleted: (event) => { deletedUniverses.push(event); maybeThrow(); },
  });
  const send = (path, options) => handle(apiRequest(path, options), "127.0.0.1");

  const created = await send("/api/universes", {
    method: "POST",
    body: { creationAttemptId: randomUUID(), name: "Live", recovery: { kind: "code" } },
  });
  const ownerCookie = sessionCookiePair(created);
  const { data: { universe, credentials } } = await created.json();
  const ownerSessionId = database.records.get(universe.id).sessions[0]._id;

  // Missing session logout should not trigger onSessionClosed.
  expect((await send("/api/sessions/current", { method: "DELETE" })).status).toBe(200);
  expect(closedSessions).toEqual([]);

  const originalError = console.error;
  console.error = () => {};
  try {
    shouldThrow = true;
    expect((await send("/api/sessions/current", { method: "DELETE", cookie: ownerCookie })).status).toBe(200);
    expect(closedSessions).toEqual([{ universeId: universe.id, sessionId: ownerSessionId }]);

    const recovered = await send("/api/universes/recovery", {
      method: "POST",
      body: { roomCode: universe.roomCode, recovery: credentials.recovery, newRecovery: { kind: "code" } },
    });
    expect(recovered.status).toBe(200);
    const recoveredCookie = sessionCookiePair(recovered);
    const nextVersion = database.records.get(universe.id).credentials.owner.version;
    expect(accessChanges).toEqual([{
      type: "recovery",
      universeId: universe.id,
      role: roles.owner,
      minCredentialVersion: nextVersion,
    }]);

    const rotated = await send(`/api/universes/${universe.id}/keys/rotate`, {
      method: "POST",
      cookie: recoveredCookie,
      body: { role: "viewer", action: "public" },
    });
    expect(rotated.status).toBe(200);
    expect(accessChanges.at(-1)).toEqual({
      type: "viewer_access",
      universeId: universe.id,
      role: roles.viewer,
      viewerAccess: "public",
    });

    const deleted = await send(`/api/universes/${universe.id}`, {
      method: "DELETE",
      cookie: recoveredCookie,
    });
    expect(deleted.status).toBe(202);
    expect(deletedUniverses).toEqual([{ universeId: universe.id }]);
  } finally {
    console.error = originalError;
  }
});
