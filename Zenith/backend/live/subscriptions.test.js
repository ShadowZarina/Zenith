import { expect, test } from "bun:test";
import { accessFixture } from "../testing/access-fixtures.js";
import { MAX_WS_PAYLOAD_BYTES, WS_CLOSE_CODES, WS_CLOSE_REASONS } from "./constants.js";
import { createLiveLifecycle } from "./lifecycle.js";
import { createLiveRegistry, createSubscriptionHandler } from "./subscriptions.js";

function seedSystems(database, universeId, systemIds) {
  const record = database.records.get(universeId);
  record.galaxies = [{ _id: "gal-1", universeId, name: "Main" }];
  record.systems = systemIds.map((id, index) => ({
    _id: id,
    universeId,
    galaxyId: "gal-1",
    name: index === 0 ? "General" : `System ${index}`,
    isDefault: index === 0,
    revision: 0,
    stars: [],
    connections: [],
  }));
}

function makeSocket(universeId, session, overrides = {}) {
  return {
    data: {
      socketId: crypto.randomUUID(),
      universeId,
      sessionId: session._id,
      role: session.role,
      credentialVersion: session.credentialVersion,
      expiresAt: new Date(session.expiresAt.getTime()),
      subscribedSystemId: null,
      ...overrides,
    },
    sent: [],
    closed: [],
    send(msg) { this.sent.push(JSON.parse(msg)); },
    close(code, reason) { this.closed.push({ code, reason }); },
  };
}

function setup(database, getNow = () => new Date()) {
  const registry = createLiveRegistry();
  const lifecycle = createLiveLifecycle({ registry, getNow });
  const subscriptions = createSubscriptionHandler({
    getDatabase: () => database,
    registry,
    lifecycle,
    getNow,
  });
  return { registry, lifecycle, subscriptions };
}

test("subscribes to a valid system in the socket's universe and switches only after authorization", async () => {
  const fixture = await accessFixture();
  seedSystems(fixture.database, fixture.universe.id, ["sys-1", "sys-2"]);
  const session = fixture.database.records.get(fixture.universe.id).sessions[0];
  const { registry, subscriptions } = setup(fixture.database);
  const ws = makeSocket(fixture.universe.id, session);
  registry.register(ws);

  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));
  expect(ws.data.subscribedSystemId).toBe("sys-1");
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-1")).toEqual([ws]);
  expect(ws.sent).toEqual([{ type: "subscribed", universeId: fixture.universe.id, systemId: "sys-1" }]);

  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-2" }));
  expect(ws.data.subscribedSystemId).toBe("sys-2");
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-1")).toEqual([]);
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-2")).toEqual([ws]);

  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "missing-sys" }));
  expect(ws.data.subscribedSystemId).toBe("sys-2");
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-2")).toEqual([ws]);
  expect(ws.sent.at(-1)).toMatchObject({ type: "error", error: { code: "NOT_FOUND" } });
});

test("rejects binary frames, malformed JSON, extra keys, mutations, invalid IDs, and oversized payloads", async () => {
  const fixture = await accessFixture();
  seedSystems(fixture.database, fixture.universe.id, ["sys-1"]);
  const session = fixture.database.records.get(fixture.universe.id).sessions[0];
  const { registry, subscriptions } = setup(fixture.database);
  const ws = makeSocket(fixture.universe.id, session);
  registry.register(ws);
  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));

  const badMessages = [
    new Uint8Array([1, 2, 3]),
    "{not-json",
    "[]",
    "null",
    JSON.stringify({ type: "subscribe" }),
    JSON.stringify({ type: "subscribe", systemId: "sys-1", extra: true }),
    JSON.stringify({ type: "system.update", systemId: "sys-1" }),
    JSON.stringify({ type: "subscribe", systemId: "bad id" }),
    JSON.stringify({ type: "subscribe", systemId: "$sys" }),
    "x".repeat(MAX_WS_PAYLOAD_BYTES + 1),
  ];

  for (const msg of badMessages) {
    await subscriptions.handleMessage(ws, msg);
  }

  expect(ws.data.subscribedSystemId).toBe("sys-1");
  expect(ws.closed).toEqual([]);
  for (let i = 1; i < ws.sent.length; i++) {
    expect(ws.sent[i].type).toBe("error");
    expect(typeof ws.sent[i].error.code).toBe("string");
    expect(typeof ws.sent[i].error.message).toBe("string");
  }
  expect(ws.sent.at(-1).error.code).toBe("PAYLOAD_TOO_LARGE");
});

test("rejects cross-universe system IDs without replacing the active subscription", async () => {
  const first = await accessFixture();
  const second = await accessFixture(first.database);
  seedSystems(first.database, first.universe.id, ["sys-first"]);
  seedSystems(first.database, second.universe.id, ["sys-second"]);
  const session = first.database.records.get(first.universe.id).sessions[0];
  const { registry, subscriptions } = setup(first.database);
  const ws = makeSocket(first.universe.id, session);
  registry.register(ws);

  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-first" }));
  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-second" }));

  expect(ws.data.subscribedSystemId).toBe("sys-first");
  expect(ws.sent.at(-1)).toMatchObject({ type: "error", error: { code: "NOT_FOUND" } });
});

test("closes sockets with 4404 when universe is missing or deleting and with 4401 when grant is invalid", async () => {
  const fixture = await accessFixture();
  seedSystems(fixture.database, fixture.universe.id, ["sys-1"]);
  const record = fixture.database.records.get(fixture.universe.id);
  const session = record.sessions[0];

  {
    const { registry, subscriptions } = setup(fixture.database);
    const ws = makeSocket(fixture.universe.id, session);
    registry.register(ws);
    record.sessions[0].revokedAt = new Date();
    await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));
    expect(ws.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
    expect(registry.hasSocket(ws)).toBe(false);
    record.sessions[0].revokedAt = null;
  }

  {
    const { registry, subscriptions } = setup(fixture.database);
    const ws1 = makeSocket(fixture.universe.id, session);
    const ws2 = makeSocket(fixture.universe.id, session);
    registry.register(ws1);
    registry.register(ws2);
    record.state = "deleting";
    await subscriptions.handleMessage(ws1, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));
    expect(ws1.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
    expect(ws2.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
    expect(registry.counts().total).toBe(0);
  }
});

test("does not re-register a socket closed during async subscribe or let stale subscribes win", async () => {
  const fixture = await accessFixture();
  seedSystems(fixture.database, fixture.universe.id, ["sys-1", "sys-2"]);
  const session = fixture.database.records.get(fixture.universe.id).sessions[0];
  const { registry, subscriptions } = setup(fixture.database);
  const ws = makeSocket(fixture.universe.id, session);
  registry.register(ws);

  const originalFindOne = fixture.database.universes.findOne;
  const resolvers = [];
  fixture.database.universes.findOne = (...args) => {
    const gate = new Promise((resolve) => resolvers.push(resolve));
    return gate.then(() => originalFindOne(...args));
  };

  const firstAttempt = subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));
  const secondAttempt = subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-2" }));
  resolvers[1]();
  await secondAttempt;
  resolvers[0]();
  await firstAttempt;

  expect(ws.data.subscribedSystemId).toBe("sys-2");
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-1")).toEqual([]);
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-2")).toEqual([ws]);

  const wsClosed = makeSocket(fixture.universe.id, session);
  registry.register(wsClosed);
  const thirdAttempt = subscriptions.handleMessage(wsClosed, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));
  subscriptions.handleClose(wsClosed);
  resolvers[2]();
  await thirdAttempt;

  expect(registry.hasSocket(wsClosed)).toBe(false);
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-1")).toEqual([]);
  expect(wsClosed.sent).toEqual([]);
});

test("keeps existing subscription when MongoDB lookup fails", async () => {
  const fixture = await accessFixture();
  seedSystems(fixture.database, fixture.universe.id, ["sys-1", "sys-2"]);
  const session = fixture.database.records.get(fixture.universe.id).sessions[0];
  const { registry, subscriptions } = setup(fixture.database);
  const ws = makeSocket(fixture.universe.id, session);
  registry.register(ws);

  await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-1" }));
  const originalFindOne = fixture.database.universes.findOne;
  const originalError = console.error;
  console.error = () => {};
  fixture.database.universes.findOne = async () => { throw new Error("db down"); };
  try {
    await subscriptions.handleMessage(ws, JSON.stringify({ type: "subscribe", systemId: "sys-2" }));
  } finally {
    fixture.database.universes.findOne = originalFindOne;
    console.error = originalError;
  }

  expect(ws.data.subscribedSystemId).toBe("sys-1");
  expect(ws.sent.at(-1)).toMatchObject({ type: "error", error: { code: "DATABASE_UNAVAILABLE" } });
});
