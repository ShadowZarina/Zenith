import { expect, test } from "bun:test";
import { accessFixture, origin } from "../testing/access-fixtures.js";
import {
  MAX_WS_CONNECTIONS, MAX_WS_PER_SESSION, MAX_WS_PER_UNIVERSE, WS_RETRY_AFTER_SEC,
} from "./constants.js";
import { createLiveRegistry } from "./subscriptions.js";
import { createUpgradeHandler } from "./upgrade.js";

function wsRequest(path = "/api/live", { method = "GET", cookie, headers = {}, upgrade = true } = {}) {
  const reqHeaders = new Headers({ Origin: origin, ...headers });
  if (cookie) reqHeaders.set("Cookie", cookie);
  if (upgrade) {
    reqHeaders.set("Upgrade", "websocket");
    reqHeaders.set("Connection", "Upgrade");
  }
  return new Request(origin + path, { method, headers: reqHeaders });
}

function makeSocket(overrides = {}) {
  return {
    data: {
      socketId: crypto.randomUUID(),
      universeId: "u-1",
      sessionId: "s-1",
      role: "owner",
      credentialVersion: 1,
      expiresAt: new Date(Date.now() + 60_000),
      subscribedSystemId: null,
      ...overrides,
    },
    sent: [],
    closed: [],
    send(msg) { this.sent.push(msg); },
    close(code, reason) { this.closed.push({ code, reason }); },
  };
}

function setup({ allowedOrigins = [origin], isDatabaseReady = () => true } = {}) {
  let db;
  const registry = createLiveRegistry();
  const upgrade = createUpgradeHandler({
    allowedOrigins,
    getDatabase: () => db,
    isDatabaseReady,
    registry,
  });
  return {
    registry,
    upgrade,
    setDatabase(next) { db = next; },
  };
}

test("rejects non-GET methods with 405 and Allow: GET", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);
  const res = await upgrade(wsRequest("/api/live", { method: "POST", cookie: fixture.cookie }), { upgrade: () => true });
  expect(res.status).toBe(405);
  expect(res.headers.get("allow")).toBe("GET");
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
});

test("rejects any query string including bare trailing question mark with 400", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);
  for (const path of ["/api/live?token=abc", "/api/live?"]) {
    const res = await upgrade(wsRequest(path, { cookie: fixture.cookie }), { upgrade: () => true });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("INVALID_REQUEST");
  }
});

test("requires exact allowlisted Origin header", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);
  for (const headers of [
    { Origin: "" },
    { Origin: "null" },
    { Origin: "https://zenith.example.evil" },
    { Origin: "https://zenith.example/" },
  ]) {
    const req = new Request(origin + "/api/live", {
      method: "GET",
      headers: { Cookie: fixture.cookie, Upgrade: "websocket", ...headers },
    });
    const res = await upgrade(req, { upgrade: () => true });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("FORBIDDEN");
  }

  const missingOrigin = new Request(origin + "/api/live", {
    method: "GET",
    headers: { Cookie: fixture.cookie, Upgrade: "websocket" },
  });
  const res = await upgrade(missingOrigin, { upgrade: () => true });
  expect(res.status).toBe(403);
});

test("returns 503 DATABASE_UNAVAILABLE when database is not ready", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup({ isDatabaseReady: () => false });
  setDatabase(fixture.database);
  const res = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), { upgrade: () => true });
  expect(res.status).toBe(503);
  expect((await res.json()).error.code).toBe("DATABASE_UNAVAILABLE");
});

test("requires product indexes even when the first request is an upgrade, then retries after repair", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);
  const collection = fixture.database.universes;
  const listIndexes = collection.listIndexes;
  collection.listIndexes = () => ({ toArray: async () => [] });
  const request = wsRequest("/api/live", { cookie: fixture.cookie });
  let calls = 0;
  const server = { upgrade() { calls++; return true; } };
  const rejected = await upgrade(request, server);
  expect(rejected.status).toBe(503);
  expect(calls).toBe(0);

  collection.listIndexes = listIndexes;
  expect(await upgrade(request, server)).toBeUndefined();
  expect(calls).toBe(1);
});

test("rejects missing, invalid, expired, and revoked sessions with 401", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);

  const missing = await upgrade(wsRequest("/api/live"), { upgrade: () => true });
  expect(missing.status).toBe(401);
  expect((await missing.json()).error.code).toBe("UNAUTHORIZED");

  const bogus = await upgrade(wsRequest("/api/live", { cookie: "zenith_session=" + "a".repeat(43) }), { upgrade: () => true });
  expect(bogus.status).toBe(401);

  const record = fixture.database.records.get(fixture.universe.id);
  record.sessions[0].expiresAt = new Date(Date.now() - 1000);
  const expired = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), { upgrade: () => true });
  expect(expired.status).toBe(401);

  record.sessions[0].expiresAt = new Date(Date.now() + 60_000);
  record.sessions[0].revokedAt = new Date();
  const revoked = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), { upgrade: () => true });
  expect(revoked.status).toBe(401);
});

test("rejects per-session, per-universe, and global capacity overflows with 429 and Retry-After", async () => {
  const fixture = await accessFixture();
  const session = fixture.database.records.get(fixture.universe.id).sessions[0];

  {
    const { registry, upgrade, setDatabase } = setup();
    setDatabase(fixture.database);
    for (let i = 0; i < MAX_WS_PER_SESSION; i++) {
      registry.register(makeSocket({ universeId: fixture.universe.id, sessionId: session._id }));
    }
    const res = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), { upgrade: () => true });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(String(WS_RETRY_AFTER_SEC));
    expect((await res.json()).error.code).toBe("RATE_LIMITED");
  }

  {
    const { registry, upgrade, setDatabase } = setup();
    setDatabase(fixture.database);
    for (let i = 0; i < MAX_WS_PER_UNIVERSE; i++) {
      registry.register(makeSocket({ universeId: fixture.universe.id, sessionId: `other-s-${i}` }));
    }
    const res = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), { upgrade: () => true });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(String(WS_RETRY_AFTER_SEC));
  }

  {
    const { registry, upgrade, setDatabase } = setup();
    setDatabase(fixture.database);
    for (let i = 0; i < MAX_WS_CONNECTIONS; i++) {
      registry.register(makeSocket({ universeId: `u-${Math.floor(i / MAX_WS_PER_UNIVERSE)}`, sessionId: `g-s-${i}` }));
    }
    const res = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), { upgrade: () => true });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(String(WS_RETRY_AFTER_SEC));
  }
});

test("rejects non-upgrade requests with 400", async () => {
  const fixture = await accessFixture();
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);

  let upgradeCalls = 0;
  const noHeader = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie, upgrade: false }), {
    upgrade() { upgradeCalls++; return true; },
  });
  expect(noHeader.status).toBe(400);
  expect((await noHeader.json()).error.code).toBe("INVALID_REQUEST");
  const missingToken = wsRequest("/api/live", { cookie: fixture.cookie });
  missingToken.headers.set("Connection", "keep-alive");
  expect((await upgrade(missingToken, { upgrade() { upgradeCalls++; return true; } })).status).toBe(400);
  expect(upgradeCalls).toBe(0);

  const rejectedUpgrade = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), {
    upgrade() { return false; },
  });
  expect(rejectedUpgrade.status).toBe(400);
  expect((await rejectedUpgrade.json()).error.code).toBe("INVALID_REQUEST");
});

test("upgrades valid request with safe socket metadata and returns undefined", async () => {
  const fixture = await accessFixture();
  const session = fixture.database.records.get(fixture.universe.id).sessions[0];
  const { upgrade, setDatabase } = setup();
  setDatabase(fixture.database);

  let captured;
  const res = await upgrade(wsRequest("/api/live", { cookie: fixture.cookie }), {
    upgrade(request, options) {
      captured = { request, data: options.data };
      return true;
    },
  });

  expect(res).toBeUndefined();
  expect(Object.keys(captured.data).sort()).toEqual([
    "credentialVersion",
    "expiresAt",
    "role",
    "sessionId",
    "socketId",
    "subscribedSystemId",
    "universeId",
  ]);
  expect(captured.data.universeId).toBe(fixture.universe.id);
  expect(captured.data.sessionId).toBe(session._id);
  expect(captured.data.role).toBe("owner");
  expect(captured.data.credentialVersion).toBe(session.credentialVersion);
  expect(captured.data.expiresAt).toBeInstanceOf(Date);
  expect(captured.data.expiresAt.getTime()).toBe(session.expiresAt.getTime());
  expect(captured.data.subscribedSystemId).toBeNull();
  expect(JSON.stringify(captured.data)).not.toContain(session.tokenVerifier);
  expect(JSON.stringify(captured.data)).not.toContain(fixture.cookie);
});
