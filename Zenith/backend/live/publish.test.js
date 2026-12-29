import { expect, test } from "bun:test";
import { issueSession } from "../access/session-service.js";
import { hierarchyUpdatedEvent, roles, systemUpdatedEvent, viewerAccessModes } from "../contracts/model.js";
import { accessFixture } from "../testing/access-fixtures.js";
import { WS_CLOSE_CODES, WS_CLOSE_REASONS } from "./constants.js";
import { createLiveLifecycle } from "./lifecycle.js";
import { createPublishHandler } from "./publish.js";
import { createLiveRegistry } from "./subscriptions.js";

function makeSocket(universeId, session, { systemId = null, send } = {}) {
  const socket = {
    data: {
      socketId: crypto.randomUUID(),
      universeId,
      sessionId: session._id,
      role: session.role,
      credentialVersion: session.credentialVersion,
      expiresAt: new Date(session.expiresAt.getTime()),
      subscribedSystemId: systemId,
    },
    sent: [],
    closed: [],
    send: send ?? function defaultSend(msg) { this.sent.push(JSON.parse(msg)); },
    close(code, reason) { this.closed.push({ code, reason }); },
  };
  return socket;
}

function setup(database, getNow = () => new Date()) {
  const registry = createLiveRegistry();
  const lifecycle = createLiveLifecycle({ registry, getNow });
  const publish = createPublishHandler({ getDatabase: () => database, registry, lifecycle, getNow });
  return { registry, lifecycle, publish };
}

test("exits early without querying MongoDB when there are no subscribers or event is invalid", async () => {
  const fixture = await accessFixture();
  let calls = 0;
  const originalFindOne = fixture.database.universes.findOne;
  fixture.database.universes.findOne = async (...args) => {
    calls++;
    return originalFindOne(...args);
  };
  const { publish } = setup(fixture.database);

  await publish.onSystemUpdated(systemUpdatedEvent(fixture.universe.id, "sys-1", 1));
  await publish.onSystemUpdated({ universeId: "bad id", systemId: "sys-1", revision: 1 });
  await publish.onSystemUpdated({ universeId: fixture.universe.id, systemId: "sys-1", revision: -1 });
  expect(calls).toBe(0);
});

test("loads universe once, broadcasts to valid subscribers, and closes invalid ones with 4401", async () => {
  const fixture = await accessFixture();
  const record = fixture.database.records.get(fixture.universe.id);
  const viewerIssued = issueSession(record, roles.viewer);
  record.sessions = viewerIssued.candidate.sessions;
  const secondViewerIssued = issueSession(record, roles.viewer);
  record.sessions = secondViewerIssued.candidate.sessions;

  const [ownerSession, validViewer, revokedViewer] = record.sessions;
  revokedViewer.revokedAt = new Date();

  const { registry, publish } = setup(fixture.database);
  const ownerWs = makeSocket(fixture.universe.id, ownerSession, { systemId: "sys-1" });
  const viewerWs = makeSocket(fixture.universe.id, validViewer, { systemId: "sys-1" });
  const revokedWs = makeSocket(fixture.universe.id, revokedViewer, { systemId: "sys-1" });
  const staleVersionWs = makeSocket(fixture.universe.id, ownerSession, { systemId: "sys-1" });
  staleVersionWs.data.credentialVersion = 0;
  const roleMismatchWs = makeSocket(fixture.universe.id, validViewer, { systemId: "sys-1" });
  roleMismatchWs.data.role = roles.owner;

  for (const ws of [ownerWs, viewerWs, revokedWs, staleVersionWs, roleMismatchWs]) {
    registry.register(ws);
  }

  let calls = 0;
  const originalFindOne = fixture.database.universes.findOne;
  fixture.database.universes.findOne = async (...args) => {
    calls++;
    return originalFindOne(...args);
  };

  const event = systemUpdatedEvent(fixture.universe.id, "sys-1", 4);
  await publish.onSystemUpdated(event);

  expect(calls).toBe(1);
  expect(ownerWs.sent).toEqual([event]);
  expect(viewerWs.sent).toEqual([event]);
  expect(ownerWs.closed).toEqual([]);
  expect(viewerWs.closed).toEqual([]);
  for (const invalid of [revokedWs, staleVersionWs, roleMismatchWs]) {
    expect(invalid.sent).toEqual([]);
    expect(invalid.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
    expect(registry.hasSocket(invalid)).toBe(false);
  }
});

test("closes viewer sockets with 4401 when viewerAccess is turned off", async () => {
  const fixture = await accessFixture();
  const record = fixture.database.records.get(fixture.universe.id);
  const viewerIssued = issueSession(record, roles.viewer);
  record.sessions = viewerIssued.candidate.sessions;
  const [ownerSession, viewerSession] = record.sessions;
  record.viewerAccess = viewerAccessModes.off;

  const { registry, publish } = setup(fixture.database);
  const ownerWs = makeSocket(fixture.universe.id, ownerSession, { systemId: "sys-1" });
  const viewerWs = makeSocket(fixture.universe.id, viewerSession, { systemId: "sys-1" });
  registry.register(ownerWs);
  registry.register(viewerWs);

  const event = systemUpdatedEvent(fixture.universe.id, "sys-1", 2);
  await publish.onSystemUpdated(event);

  expect(ownerWs.sent).toEqual([event]);
  expect(viewerWs.sent).toEqual([]);
  expect(viewerWs.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
});

test("closes all sockets in the universe with 4404 when universe is missing or deleting", async () => {
  const first = await accessFixture();
  const second = await accessFixture(first.database);
  const firstRecord = first.database.records.get(first.universe.id);
  const secondRecord = first.database.records.get(second.universe.id);
  const [firstSession] = firstRecord.sessions;
  const [secondSession] = secondRecord.sessions;

  const { registry, publish } = setup(first.database);
  const sys1 = makeSocket(first.universe.id, firstSession, { systemId: "sys-1" });
  const sys2 = makeSocket(first.universe.id, firstSession, { systemId: "sys-2" });
  const other = makeSocket(second.universe.id, secondSession, { systemId: "sys-1" });
  registry.register(sys1);
  registry.register(sys2);
  registry.register(other);

  firstRecord.state = "deleting";
  await publish.onSystemUpdated(systemUpdatedEvent(first.universe.id, "sys-1", 3));

  expect(sys1.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
  expect(sys2.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
  expect(other.closed).toEqual([]);
  expect(registry.hasSocket(other)).toBe(true);

  first.database.records.delete(second.universe.id);
  await publish.onSystemUpdated(systemUpdatedEvent(second.universe.id, "sys-1", 1));
  expect(other.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
});

test("isolates and removes sockets whose send() throws without affecting peers", async () => {
  const fixture = await accessFixture();
  const [ownerSession] = fixture.database.records.get(fixture.universe.id).sessions;
  const { registry, publish } = setup(fixture.database);
  const broken = makeSocket(fixture.universe.id, ownerSession, {
    systemId: "sys-1",
    send() { throw new Error("broken pipe"); },
  });
  const healthy = makeSocket(fixture.universe.id, ownerSession, { systemId: "sys-1" });
  registry.register(broken);
  registry.register(healthy);

  const event = systemUpdatedEvent(fixture.universe.id, "sys-1", 7);
  await publish.onSystemUpdated(event);

  expect(registry.hasSocket(broken)).toBe(false);
  expect(broken.closed).toHaveLength(1);
  expect(healthy.sent).toEqual([event]);
  expect(registry.hasSocket(healthy)).toBe(true);
});

test("removes a dropped send but keeps a queued message under backpressure", async () => {
  const fixture = await accessFixture();
  const [session] = fixture.database.records.get(fixture.universe.id).sessions;
  const { registry, publish } = setup(fixture.database);
  const dropped = makeSocket(fixture.universe.id, session, { systemId: "sys-1", send: () => 0 });
  const queued = makeSocket(fixture.universe.id, session, { systemId: "sys-1", send: () => -1 });
  registry.register(dropped);
  registry.register(queued);
  await publish.onSystemUpdated(systemUpdatedEvent(fixture.universe.id, "sys-1", 7));
  expect(dropped.closed[0].code).toBe(1011);
  expect(registry.getSystemSubscribers(fixture.universe.id, "sys-1")).toEqual([queued]);
});

test("a failed grant lookup forces catch-up only for subscribers to the changed system", async () => {
  const fixture = await accessFixture();
  const [session] = fixture.database.records.get(fixture.universe.id).sessions;
  const { registry, publish } = setup(fixture.database);
  const affected = makeSocket(fixture.universe.id, session, { systemId: "sys-1" });
  const other = makeSocket(fixture.universe.id, session, { systemId: "sys-2" });
  registry.register(affected);
  registry.register(other);
  fixture.database.universes.findOne = async () => { throw new Error("db down"); };
  await publish.onSystemUpdated(systemUpdatedEvent(fixture.universe.id, "sys-1", 7));
  expect(affected.sent).toEqual([]);
  expect(affected.closed[0].code).toBe(1011);
  expect(registry.hasSocket(affected)).toBe(false);
  expect(registry.hasSocket(other)).toBe(true);
});

test("skips a socket that switched systems while loading the universe", async () => {
  const fixture = await accessFixture();
  const [ownerSession] = fixture.database.records.get(fixture.universe.id).sessions;
  const { registry, publish } = setup(fixture.database);
  const ws = makeSocket(fixture.universe.id, ownerSession, { systemId: "sys-1" });
  registry.register(ws);

  const originalFindOne = fixture.database.universes.findOne;
  fixture.database.universes.findOne = async (...args) => {
    registry.setSubscription(ws, "sys-2");
    return originalFindOne(...args);
  };

  await publish.onSystemUpdated(systemUpdatedEvent(fixture.universe.id, "sys-1", 1));
  expect(ws.sent).toEqual([]);
  expect(ws.closed).toEqual([]);
});

test("onHierarchyUpdated exits early without querying MongoDB when there are no sockets or event is invalid", async () => {
  const fixture = await accessFixture();
  let calls = 0;
  const originalFindOne = fixture.database.universes.findOne;
  fixture.database.universes.findOne = async (...args) => {
    calls++;
    return originalFindOne(...args);
  };
  const { publish } = setup(fixture.database);

  await publish.onHierarchyUpdated(hierarchyUpdatedEvent(fixture.universe.id));
  await publish.onHierarchyUpdated({ universeId: "bad id" });
  await publish.onHierarchyUpdated(null);
  expect(calls).toBe(0);
});

test("onHierarchyUpdated loads universe once, broadcasts to subscribed and unsubscribed sockets in that universe only, and closes invalid ones with 4401", async () => {
  const first = await accessFixture();
  const second = await accessFixture(first.database);
  const record = first.database.records.get(first.universe.id);
  const secondRecord = first.database.records.get(second.universe.id);
  const viewerIssued = issueSession(record, roles.viewer);
  record.sessions = viewerIssued.candidate.sessions;
  const secondViewerIssued = issueSession(record, roles.viewer);
  record.sessions = secondViewerIssued.candidate.sessions;

  const [ownerSession, validViewer, revokedViewer] = record.sessions;
  revokedViewer.revokedAt = new Date();
  const [otherSession] = secondRecord.sessions;

  const { registry, publish } = setup(first.database);
  const subscribedOwnerWs = makeSocket(first.universe.id, ownerSession, { systemId: "sys-1" });
  const unsubscribedViewerWs = makeSocket(first.universe.id, validViewer, { systemId: null });
  const revokedWs = makeSocket(first.universe.id, revokedViewer, { systemId: null });
  const staleVersionWs = makeSocket(first.universe.id, ownerSession, { systemId: "sys-1" });
  staleVersionWs.data.credentialVersion = 0;
  const otherUniverseWs = makeSocket(second.universe.id, otherSession, { systemId: null });

  for (const ws of [subscribedOwnerWs, unsubscribedViewerWs, revokedWs, staleVersionWs, otherUniverseWs]) {
    registry.register(ws);
  }

  let calls = 0;
  const originalFindOne = first.database.universes.findOne;
  first.database.universes.findOne = async (...args) => {
    calls++;
    return originalFindOne(...args);
  };

  const event = hierarchyUpdatedEvent(first.universe.id);
  await publish.onHierarchyUpdated(event);

  expect(calls).toBe(1);
  expect(subscribedOwnerWs.sent).toEqual([event]);
  expect(unsubscribedViewerWs.sent).toEqual([event]);
  expect(otherUniverseWs.sent).toEqual([]);
  expect(otherUniverseWs.closed).toEqual([]);
  for (const invalid of [revokedWs, staleVersionWs]) {
    expect(invalid.sent).toEqual([]);
    expect(invalid.closed).toEqual([{ code: WS_CLOSE_CODES.ACCESS_ENDED, reason: WS_CLOSE_REASONS.ACCESS_ENDED }]);
    expect(registry.hasSocket(invalid)).toBe(false);
  }
});

test("onHierarchyUpdated closes all sockets in the universe with 4404 when universe is missing or deleting", async () => {
  const first = await accessFixture();
  const second = await accessFixture(first.database);
  const firstRecord = first.database.records.get(first.universe.id);
  const secondRecord = first.database.records.get(second.universe.id);
  const [firstSession] = firstRecord.sessions;
  const [secondSession] = secondRecord.sessions;

  const { registry, publish } = setup(first.database);
  const subscribed = makeSocket(first.universe.id, firstSession, { systemId: "sys-1" });
  const unsubscribed = makeSocket(first.universe.id, firstSession, { systemId: null });
  const other = makeSocket(second.universe.id, secondSession, { systemId: null });
  registry.register(subscribed);
  registry.register(unsubscribed);
  registry.register(other);

  firstRecord.state = "deleting";
  await publish.onHierarchyUpdated(hierarchyUpdatedEvent(first.universe.id));

  expect(subscribed.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
  expect(unsubscribed.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
  expect(other.closed).toEqual([]);
  expect(registry.hasSocket(other)).toBe(true);

  first.database.records.delete(second.universe.id);
  await publish.onHierarchyUpdated(hierarchyUpdatedEvent(second.universe.id));
  expect(other.closed).toEqual([{ code: WS_CLOSE_CODES.UNIVERSE_DELETED, reason: WS_CLOSE_REASONS.UNIVERSE_DELETED }]);
});

test("onHierarchyUpdated closes all sockets in the affected universe with 1011 on database error", async () => {
  const first = await accessFixture();
  const second = await accessFixture(first.database);
  const [firstSession] = first.database.records.get(first.universe.id).sessions;
  const [secondSession] = first.database.records.get(second.universe.id).sessions;

  const { registry, publish } = setup(first.database);
  const subscribed = makeSocket(first.universe.id, firstSession, { systemId: "sys-1" });
  const unsubscribed = makeSocket(first.universe.id, firstSession, { systemId: null });
  const other = makeSocket(second.universe.id, secondSession, { systemId: null });
  registry.register(subscribed);
  registry.register(unsubscribed);
  registry.register(other);

  first.database.universes.findOne = async () => { throw new Error("db down"); };
  await publish.onHierarchyUpdated(hierarchyUpdatedEvent(first.universe.id));

  expect(subscribed.sent).toEqual([]);
  expect(unsubscribed.sent).toEqual([]);
  expect(subscribed.closed).toEqual([{ code: 1011, reason: "Live refresh required" }]);
  expect(unsubscribed.closed).toEqual([{ code: 1011, reason: "Live refresh required" }]);
  expect(registry.hasSocket(subscribed)).toBe(false);
  expect(registry.hasSocket(unsubscribed)).toBe(false);
  expect(other.closed).toEqual([]);
  expect(registry.hasSocket(other)).toBe(true);
});
