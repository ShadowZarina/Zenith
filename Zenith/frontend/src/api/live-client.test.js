import { describe, expect, test } from "bun:test";
import {
  LIVE_CLOSE_ACCESS_ENDED,
  LIVE_CLOSE_UNIVERSE_DELETED,
  computeReconnectDelay,
  createLiveClient,
  resolveLiveWebSocketUrl,
} from "./live-client.js";

function createFakeTimerHarness() {
  let nextId = 1;
  const timers = new Map();

  function setTimeoutImpl(fn, delay) {
    const id = nextId++;
    timers.set(id, { id, fn, delay });
    return id;
  }

  function clearTimeoutImpl(id) {
    timers.delete(id);
  }

  function runNextTimer() {
    const first = timers.values().next().value;
    if (!first) return null;
    timers.delete(first.id);
    first.fn();
    return first.delay;
  }

  return {
    timers,
    setTimeoutImpl,
    clearTimeoutImpl,
    runNextTimer,
    pendingDelays: () => Array.from(timers.values()).map((entry) => entry.delay),
  };
}

function createFakeWebSocketFactory() {
  const instances = [];

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.closedWith = null;
      this.listeners = {
        open: new Set(),
        message: new Set(),
        close: new Set(),
        error: new Set(),
      };
      instances.push(this);
    }

    addEventListener(type, fn) {
      this.listeners[type]?.add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners[type]?.delete(fn);
    }

    send(payload) {
      this.sent.push(payload);
    }

    close(code = 1000, reason = "") {
      this.closedWith = { code, reason };
      this.emitClose(code, reason);
    }

    emitOpen() {
      for (const fn of Array.from(this.listeners.open)) {
        fn({});
      }
    }

    emitJson(payload) {
      const data = JSON.stringify(payload);
      for (const fn of Array.from(this.listeners.message)) {
        fn({ data });
      }
    }

    emitRawMessage(data) {
      for (const fn of Array.from(this.listeners.message)) {
        fn({ data });
      }
    }

    emitError(err = new Error("transport error")) {
      for (const fn of Array.from(this.listeners.error)) {
        fn(err);
      }
    }

    emitClose(code = 1006, reason = "") {
      for (const fn of Array.from(this.listeners.close)) {
        fn({ code, reason });
      }
    }
  }

  return {
    instances,
    createWebSocket: (url) => new FakeWebSocket(url),
  };
}

describe("resolveLiveWebSocketUrl", () => {
  test("derives same-origin ws/wss /api/live URL with no query string or credentials", () => {
    expect(resolveLiveWebSocketUrl({ protocol: "http:", host: "localhost:5173" }))
      .toBe("ws://localhost:5173/api/live");
    expect(resolveLiveWebSocketUrl({ protocol: "https:", host: "zenith.example.com" }))
      .toBe("wss://zenith.example.com/api/live");
  });

  test("throws when host metadata is missing", () => {
    expect(() => resolveLiveWebSocketUrl({})).toThrow();
    expect(() => resolveLiveWebSocketUrl({ protocol: "https:", host: "" })).toThrow();
  });
});

describe("computeReconnectDelay", () => {
  test("follows 1000 -> 2000 -> 4000 -> 8000 -> max 15000ms progression", () => {
    const mid = () => 0.5;
    expect(computeReconnectDelay(0, mid)).toBe(1000);
    expect(computeReconnectDelay(1, mid)).toBe(2000);
    expect(computeReconnectDelay(2, mid)).toBe(4000);
    expect(computeReconnectDelay(3, mid)).toBe(8000);
    expect(computeReconnectDelay(4, mid)).toBe(15000);
    expect(computeReconnectDelay(9, mid)).toBe(15000);
  });

  test("applies jitter across [0, 1) while strictly capping at 15000ms", () => {
    expect(computeReconnectDelay(0, () => 0)).toBe(800);
    expect(computeReconnectDelay(0, () => 0.9999)).toBe(1200);
    expect(computeReconnectDelay(4, () => 0)).toBe(12000);
    expect(computeReconnectDelay(4, () => 1)).toBe(15000);
    expect(computeReconnectDelay(12, () => 1)).toBe(15000);
  });
});

describe("createLiveClient", () => {
  test("stays idle until connect() is called and sends queued subscribe on open", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const statuses = [];
    const subscribedEvents = [];

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      location: { protocol: "https:", host: "app.zenith.test" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      onStatusChange: (next) => statuses.push(next),
      onSubscribed: (event) => subscribedEvents.push(event),
    });

    expect(client.getStatus()).toBe("idle");
    expect(instances).toHaveLength(0);

    // Queue subscription before connecting.
    client.subscribe("sys-alpha");
    expect(client.getActiveSystemId()).toBe("sys-alpha");
    expect(instances).toHaveLength(0);

    client.connect();
    expect(client.getStatus()).toBe("connecting");
    expect(instances).toHaveLength(1);
    expect(instances[0].url).toBe("wss://app.zenith.test/api/live");

    instances[0].emitOpen();
    expect(client.getStatus()).toBe("connected");
    expect(instances[0].sent).toEqual([
      JSON.stringify({ type: "subscribe", systemId: "sys-alpha" }),
    ]);

    instances[0].emitJson({ type: "subscribed", universeId: "u-1", systemId: "sys-alpha" });
    expect(subscribedEvents).toEqual([{ universeId: "u-1", systemId: "sys-alpha" }]);
    expect(statuses).toEqual(["connecting", "connected"]);
  });

  test("filters system.updated by universeId, activeSystemId, and monotonic highestSeenRevision", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const updates = [];
    const errors = [];

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      location: { protocol: "http:", host: "localhost:3000" },
      onSystemUpdated: (event) => updates.push(event),
      onError: (err) => errors.push(err),
    });

    client.connect();
    instances[0].emitOpen();
    client.subscribe("sys-1");
    instances[0].emitJson({ type: "subscribed", universeId: "u-1", systemId: "sys-1" });

    // Malformed payloads are ignored safely.
    instances[0].emitRawMessage("{not-json");
    instances[0].emitRawMessage("");

    // Different universeId or different systemId are ignored.
    instances[0].emitJson({ type: "system.updated", universeId: "u-other", systemId: "sys-1", revision: 2 });
    instances[0].emitJson({ type: "system.updated", universeId: "u-1", systemId: "sys-other", revision: 2 });
    expect(updates).toEqual([]);

    // Valid newer revision is delivered; duplicate and older revisions are ignored.
    instances[0].emitJson({ type: "system.updated", universeId: "u-1", systemId: "sys-1", revision: 4 });
    instances[0].emitJson({ type: "system.updated", universeId: "u-1", systemId: "sys-1", revision: 4 });
    instances[0].emitJson({ type: "system.updated", universeId: "u-1", systemId: "sys-1", revision: 3 });
    instances[0].emitJson({ type: "system.updated", universeId: "u-1", systemId: "sys-1", revision: 5 });

    expect(updates).toEqual([
      { universeId: "u-1", systemId: "sys-1", revision: 4 },
      { universeId: "u-1", systemId: "sys-1", revision: 5 },
    ]);

    // Switching systems keeps per-system revision tracking independent.
    client.subscribe("sys-2");
    instances[0].emitJson({ type: "subscribed", universeId: "u-1", systemId: "sys-2" });
    instances[0].emitJson({ type: "system.updated", universeId: "u-1", systemId: "sys-2", revision: 2 });
    expect(updates).toHaveLength(3);
    expect(updates[2]).toEqual({ universeId: "u-1", systemId: "sys-2", revision: 2 });

    // Protocol error frames surface via onError without crashing.
    instances[0].emitJson({
      type: "error",
      error: { code: "BAD_SUBSCRIBE", message: "Unknown star system." },
    });
    expect(errors).toEqual([{ code: "BAD_SUBSCRIBE", message: "Unknown star system." }]);
  });

  test("reconnects with bounded exponential backoff, re-subscribes activeSystemId, and resets backoff after subscribed", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const subscribedEvents = [];

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      location: { protocol: "http:", host: "localhost:3000" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      random: () => 0.5,
      onSubscribed: (event) => subscribedEvents.push(event),
    });

    client.subscribe("sys-1");
    client.connect();
    instances[0].emitOpen();
    instances[0].emitJson({ type: "subscribed", universeId: "u-1", systemId: "sys-1" });
    expect(subscribedEvents).toHaveLength(1);

    // Consecutive unexpected drops escalate 1000 -> 2000 -> 4000 -> 8000 -> 15000ms.
    const expectedDelays = [1000, 2000, 4000, 8000, 15000, 15000];
    for (let i = 0; i < expectedDelays.length; i += 1) {
      const activeSocket = instances[instances.length - 1];
      activeSocket.emitError();
      activeSocket.emitClose(1006, "Abnormal closure");
      expect(client.getStatus()).toBe("reconnecting");
      expect(timerHarness.pendingDelays()).toEqual([expectedDelays[i]]);
      expect(timerHarness.runNextTimer()).toBe(expectedDelays[i]);
    }

    // Latest reconnect succeeds, re-sends subscribe("sys-1"), and invokes onSubscribed for catch-up.
    const recoveredSocket = instances[instances.length - 1];
    recoveredSocket.emitOpen();
    expect(client.getStatus()).toBe("connected");
    expect(recoveredSocket.sent).toEqual([
      JSON.stringify({ type: "subscribe", systemId: "sys-1" }),
    ]);

    recoveredSocket.emitJson({ type: "subscribed", universeId: "u-1", systemId: "sys-1" });
    expect(subscribedEvents).toHaveLength(2);

    // Backoff resets back to 1000ms after a healthy subscribed cycle.
    recoveredSocket.emitClose(1006);
    expect(timerHarness.pendingDelays()).toEqual([1000]);
  });

  test("checks the HTTP session after an opaque upgrade failure and cancels retries if access ended", async () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const ended = [];
    const client = createLiveClient({
      createWebSocket,
      location: { protocol: "https:", host: "zenith.test" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      isSessionCurrent: async () => false,
      onAccessEnded: (payload) => ended.push(payload),
    });
    client.connect();
    instances[0].emitClose(1006);
    await Promise.resolve();
    expect(client.getStatus()).toBe("revoked");
    expect(timerHarness.timers.size).toBe(0);
    expect(ended).toEqual([{ code: 4401, reason: "access-ended" }]);
  });

  test("keeps the reconnect timer when the session check fails during an outage", async () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const client = createLiveClient({
      createWebSocket,
      location: { protocol: "https:", host: "zenith.test" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      isSessionCurrent: async () => { throw new Error("offline"); },
    });
    client.connect();
    instances[0].emitClose(1006);
    await Promise.resolve();
    expect(client.getStatus()).toBe("reconnecting");
    expect(timerHarness.timers.size).toBe(1);
    client.disconnect();
  });

  test("retries a failed subscription using the existing reconnect timer", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const client = createLiveClient({
      createWebSocket,
      location: { protocol: "https:", host: "zenith.test" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
    });
    client.subscribe("sys-1");
    client.connect();
    instances[0].emitOpen();
    instances[0].emitJson({ type: "error", error: { code: "DATABASE_UNAVAILABLE" } });
    expect(client.getStatus()).toBe("reconnecting");
    timerHarness.runNextTimer();
    instances[1].emitOpen();
    expect(instances[1].sent).toEqual([JSON.stringify({ type: "subscribe", systemId: "sys-1" })]);
    client.disconnect();
  });

  test("permanently stops without retrying on 4401 (access ended) and 4404 (universe deleted)", () => {
    for (const [closeCode, expectedReason] of [
      [LIVE_CLOSE_ACCESS_ENDED, "access-ended"],
      [LIVE_CLOSE_UNIVERSE_DELETED, "universe-deleted"],
    ]) {
      const { instances, createWebSocket } = createFakeWebSocketFactory();
      const timerHarness = createFakeTimerHarness();
      const ended = [];

      const client = createLiveClient({
        universeId: "u-1",
        createWebSocket,
        location: { protocol: "https:", host: "zenith.test" },
        setTimeout: timerHarness.setTimeoutImpl,
        clearTimeout: timerHarness.clearTimeoutImpl,
        onAccessEnded: (payload) => ended.push(payload),
      });

      client.subscribe("sys-1");
      client.connect();
      instances[0].emitOpen();
      instances[0].emitError();
      instances[0].emitClose(closeCode, "Revoked");

      expect(client.getStatus()).toBe("revoked");
      expect(timerHarness.timers.size).toBe(0);
      expect(ended).toEqual([{ code: closeCode, reason: expectedReason }]);

      // Subsequent connect/subscribe calls remain inert once revoked.
      client.connect();
      client.subscribe("sys-2");
      expect(instances).toHaveLength(1);
      expect(client.getStatus()).toBe("revoked");
    }
  });

  test("manual disconnect() cancels pending timers and never invokes onAccessEnded", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const ended = [];

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      location: { protocol: "http:", host: "localhost:3000" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      random: () => 0.5,
      onAccessEnded: (payload) => ended.push(payload),
    });

    client.subscribe("sys-1");
    client.connect();
    instances[0].emitClose(1006);
    expect(client.getStatus()).toBe("reconnecting");
    expect(timerHarness.timers.size).toBe(1);

    // Disconnect while timer is pending cancels retry and stays silent.
    client.disconnect();
    expect(client.getStatus()).toBe("disconnected");
    expect(timerHarness.timers.size).toBe(0);
    expect(ended).toEqual([]);

    // Re-connect and manually disconnect an open socket (e.g., manual logout).
    client.connect();
    expect(instances).toHaveLength(2);
    instances[1].emitOpen();
    client.disconnect();
    expect(client.getStatus()).toBe("disconnected");
    expect(timerHarness.timers.size).toBe(0);
    expect(ended).toEqual([]);
  });

  test("delivers hierarchy.updated for matching universe even when activeSystemId is null and ignores other universes", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const hierarchyEvents = [];

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      location: { protocol: "https:", host: "zenith.test" },
      onHierarchyUpdated: (event) => hierarchyEvents.push(event),
    });

    client.connect();
    instances[0].emitOpen();
    expect(client.getActiveSystemId()).toBeNull();

    // Invalid or mismatched universe payloads are ignored.
    instances[0].emitJson({ type: "hierarchy.updated" });
    instances[0].emitJson({ type: "hierarchy.updated", universeId: "" });
    instances[0].emitJson({ type: "hierarchy.updated", universeId: 42 });
    instances[0].emitJson({ type: "hierarchy.updated", universeId: "u-other" });
    expect(hierarchyEvents).toEqual([]);

    // Matching universe fires on Universe/Galaxy overview before any subscribe frame.
    instances[0].emitJson({ type: "hierarchy.updated", universeId: "u-1" });
    expect(hierarchyEvents).toEqual([{ universeId: "u-1" }]);

    // Also fires while subscribed to a system and after clearing activeSystemId back to null.
    client.subscribe("sys-1");
    instances[0].emitJson({ type: "subscribed", universeId: "u-1", systemId: "sys-1" });
    instances[0].emitJson({ type: "hierarchy.updated", universeId: "u-1" });
    client.subscribe(null);
    expect(client.getActiveSystemId()).toBeNull();
    instances[0].emitJson({ type: "hierarchy.updated", universeId: "u-1" });

    expect(hierarchyEvents).toEqual([
      { universeId: "u-1" },
      { universeId: "u-1" },
      { universeId: "u-1" },
    ]);
    client.disconnect();
  });

  test("filters hierarchy.updated by confirmedUniverseId when options.universeId was omitted", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const hierarchyEvents = [];

    const client = createLiveClient({
      createWebSocket,
      location: { protocol: "https:", host: "zenith.test" },
      onHierarchyUpdated: (event) => hierarchyEvents.push(event),
    });

    client.subscribe("sys-1");
    client.connect();
    instances[0].emitOpen();
    instances[0].emitJson({ type: "subscribed", universeId: "u-confirmed", systemId: "sys-1" });
    client.subscribe(null);

    instances[0].emitJson({ type: "hierarchy.updated", universeId: "u-other" });
    instances[0].emitJson({ type: "hierarchy.updated", universeId: "u-confirmed" });
    expect(hierarchyEvents).toEqual([{ universeId: "u-confirmed" }]);
    client.disconnect();
  });

  test("reconnectNow() cancels pending backoff timer, resets attempt counter, and leaves active sockets untouched", () => {
    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      location: { protocol: "https:", host: "zenith.test" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      random: () => 0.5,
    });

    // No-op while idle (before connect).
    client.reconnectNow();
    expect(instances).toHaveLength(0);

    // No-op while connecting or connected.
    client.subscribe("sys-1");
    client.connect();
    expect(client.getStatus()).toBe("connecting");
    client.reconnectNow();
    expect(instances).toHaveLength(1);

    instances[0].emitOpen();
    expect(client.getStatus()).toBe("connected");
    client.reconnectNow();
    expect(instances).toHaveLength(1);

    // Escalate backoff to 1000 -> 2000 -> 4000ms.
    instances[0].emitClose(1006);
    expect(timerHarness.runNextTimer()).toBe(1000);
    instances[1].emitClose(1006);
    expect(timerHarness.runNextTimer()).toBe(2000);
    instances[2].emitClose(1006);
    expect(timerHarness.pendingDelays()).toEqual([4000]);
    expect(client.getStatus()).toBe("reconnecting");

    // reconnectNow() bypasses the 4000ms wait immediately and resets attempt back to 0.
    client.reconnectNow();
    expect(timerHarness.timers.size).toBe(0);
    expect(instances).toHaveLength(4);

    // If this immediate attempt also drops, backoff starts fresh at 1000ms.
    instances[3].emitClose(1006);
    expect(timerHarness.pendingDelays()).toEqual([1000]);

    // After manual disconnect(), reconnectNow() is a no-op.
    client.disconnect();
    client.reconnectNow();
    expect(instances).toHaveLength(4);
  });

  test("online browser event triggers immediate reconnect and cleans up listeners on disconnect and 4401/4404", () => {
    function createFakeEventTarget() {
      const listeners = new Map();
      return {
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          listeners.get(type)?.delete(fn);
        },
        emit(type) {
          for (const fn of Array.from(listeners.get(type) ?? [])) {
            fn();
          }
        },
        count(type) {
          return listeners.get(type)?.size ?? 0;
        },
      };
    }

    const { instances, createWebSocket } = createFakeWebSocketFactory();
    const timerHarness = createFakeTimerHarness();
    const eventTarget = createFakeEventTarget();

    const client = createLiveClient({
      universeId: "u-1",
      createWebSocket,
      eventTarget,
      location: { protocol: "https:", host: "zenith.test" },
      setTimeout: timerHarness.setTimeoutImpl,
      clearTimeout: timerHarness.clearTimeoutImpl,
      random: () => 0.5,
    });

    expect(eventTarget.count("online")).toBe(0);
    client.subscribe("sys-1");
    client.connect();
    expect(eventTarget.count("online")).toBe(1);

    instances[0].emitOpen();
    // Firing online while connected leaves the active socket alone.
    eventTarget.emit("online");
    expect(instances).toHaveLength(1);

    // Socket drops while offline; firing online reconnects immediately without waiting for timer.
    instances[0].emitClose(1006);
    expect(client.getStatus()).toBe("reconnecting");
    expect(timerHarness.pendingDelays()).toEqual([1000]);

    eventTarget.emit("online");
    expect(timerHarness.timers.size).toBe(0);
    expect(instances).toHaveLength(2);
    instances[1].emitOpen();
    expect(client.getStatus()).toBe("connected");
    expect(instances[1].sent).toEqual([
      JSON.stringify({ type: "subscribe", systemId: "sys-1" }),
    ]);

    // disconnect() removes the online listener cleanly.
    client.disconnect();
    expect(eventTarget.count("online")).toBe(0);
    eventTarget.emit("online");
    expect(instances).toHaveLength(2);

    // Reconnecting re-attaches once, and 4401 / 4404 permanent revocation removes it cleanly.
    for (const closeCode of [LIVE_CLOSE_ACCESS_ENDED, LIVE_CLOSE_UNIVERSE_DELETED]) {
      const revokedHarness = createFakeWebSocketFactory();
      const target = createFakeEventTarget();
      const revocableClient = createLiveClient({
        universeId: "u-1",
        createWebSocket: revokedHarness.createWebSocket,
        eventTarget: target,
        location: { protocol: "https:", host: "zenith.test" },
        setTimeout: timerHarness.setTimeoutImpl,
        clearTimeout: timerHarness.clearTimeoutImpl,
      });

      revocableClient.connect();
      expect(target.count("online")).toBe(1);
      revokedHarness.instances[0].emitClose(closeCode, "Revoked");
      expect(revocableClient.getStatus()).toBe("revoked");
      expect(target.count("online")).toBe(0);

      target.emit("online");
      revocableClient.reconnectNow();
      expect(revokedHarness.instances).toHaveLength(1);
    }
  });
});
