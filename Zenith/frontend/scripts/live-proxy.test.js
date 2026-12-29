import { expect, test } from "bun:test";
import { createLiveProxy } from "./live-proxy.js";

class FakeUpstreamWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url, options) {
    super();
    this.url = url;
    this.options = options;
    this.readyState = FakeUpstreamWebSocket.CONNECTING;
    this.binaryType = "blob";
    this.sent = [];
    this.closeCalls = [];
  }

  send(data) {
    this.sent.push(data);
  }

  close(code, reason) {
    this.closeCalls.push({ code, reason });
    this.readyState = FakeUpstreamWebSocket.CLOSED;
  }

  emitOpen() {
    this.readyState = FakeUpstreamWebSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  emitMessage(data) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  emitError() {
    this.dispatchEvent(new Event("error"));
  }

  emitClose(code, reason = "") {
    this.readyState = FakeUpstreamWebSocket.CLOSED;
    const event = new Event("close");
    event.code = code;
    event.reason = reason;
    this.dispatchEvent(event);
  }
}

function createFakeServer(upgradeResult = true) {
  const upgrades = [];
  return {
    upgrades,
    upgrade(request, options) {
      upgrades.push({ request, options });
      return upgradeResult;
    },
  };
}

function createFakeClientWs(data) {
  return {
    data,
    sent: [],
    closeCalls: [],
    send(payload) {
      this.sent.push(payload);
    },
    close(code, reason) {
      this.closeCalls.push({ code, reason });
    },
  };
}

function makeUpgradeRequest(url = "http://127.0.0.1:3000/api/live", extraHeaders = {}) {
  return new Request(url, {
    method: "GET",
    headers: {
      Upgrade: "websocket",
      Connection: "keep-alive, Upgrade",
      "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      "Sec-WebSocket-Version": "13",
      ...extraHeaders,
    },
  });
}

test("mirrors backend websocket limits", () => {
  const proxy = createLiveProxy();
  expect(proxy.websocket.maxPayloadLength).toBe(4096);
  expect(proxy.websocket.idleTimeout).toBe(60);
  expect(proxy.websocket.sendPings).toBe(true);
});

test("rejects non-GET requests with 405 and Allow: GET", () => {
  const logs = [];
  const server = createFakeServer();
  const proxy = createLiveProxy({ onLog: (line) => logs.push(line) });

  const response = proxy.handleUpgrade(
    new Request("http://127.0.0.1:3000/api/live?token=secret", { method: "POST" }),
    server,
  );

  expect(response.status).toBe(405);
  expect(response.headers.get("allow")).toBe("GET");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(server.upgrades).toHaveLength(0);
  expect(logs).toEqual(["[live] POST /api/live -> 405"]);
});

test("rejects non-upgrade GET requests and failed upgrades with 400", () => {
  const logs = [];
  const server = createFakeServer();
  const proxy = createLiveProxy({ onLog: (line) => logs.push(line) });

  const plainGet = proxy.handleUpgrade(new Request("http://127.0.0.1:3000/api/live"), server);
  expect(plainGet.status).toBe(400);
  expect(server.upgrades).toHaveLength(0);

  const missingConnection = proxy.handleUpgrade(
    new Request("http://127.0.0.1:3000/api/live", { headers: { Upgrade: "websocket" } }),
    server,
  );
  expect(missingConnection.status).toBe(400);
  expect(server.upgrades).toHaveLength(0);

  const failingServer = createFakeServer(false);
  const failedUpgrade = proxy.handleUpgrade(makeUpgradeRequest(), failingServer);
  expect(failedUpgrade.status).toBe(400);
  expect(failingServer.upgrades).toHaveLength(1);

  expect(logs).toEqual([
    "[live] GET /api/live -> 400 non-upgrade",
    "[live] GET /api/live -> 400 non-upgrade",
    "[live] GET /api/live -> 400 upgrade failed",
  ]);
});

test("rejects queries including a bare question mark before upgrading or forwarding credentials", () => {
  const logs = [];
  const server = createFakeServer();
  const proxy = createLiveProxy({ onLog: (line) => logs.push(line) });
  for (const suffix of ["?", "?session=supersecret"]) {
    const response = proxy.handleUpgrade(makeUpgradeRequest("http://127.0.0.1:3000/api/live" + suffix), server);
    expect(response.status).toBe(400);
  }
  expect(server.upgrades).toHaveLength(0);
  expect(logs.join("\n")).not.toContain("supersecret");
});

test("preserves Origin and Cookie and strips hop-by-hop/forwarding/handshake headers", () => {
  const logs = [];
  const created = [];
  const proxy = createLiveProxy({
    upstreamUrl: "ws://127.0.0.1:4300",
    createWebSocket: (url, options) => {
      const ws = new FakeUpstreamWebSocket(url, options);
      created.push(ws);
      return ws;
    },
    onLog: (line) => logs.push(line),
  });

  const server = createFakeServer();
  const request = makeUpgradeRequest("http://127.0.0.1:3000/api/live", {
    Origin: "http://127.0.0.1:3000",
    Cookie: "zenith_session=secretcookie",
    Host: "127.0.0.1:3000",
    Forwarded: "for=1.2.3.4",
    "X-Forwarded-For": "1.2.3.4",
    "X-Forwarded-Host": "evil.example",
    "X-Forwarded-Proto": "https",
    "X-Real-IP": "1.2.3.4",
    Connection: "keep-alive, Upgrade, X-Hop",
    "X-Hop": "strip-me",
    "Sec-WebSocket-Extensions": "permessage-deflate",
    "Sec-WebSocket-Protocol": "custom",
    "User-Agent": "ZenithTest/1.0",
  });

  const response = proxy.handleUpgrade(request, server);
  expect(response).toBeUndefined();
  expect(server.upgrades).toHaveLength(1);

  const clientWs = createFakeClientWs(server.upgrades[0].options.data);
  proxy.websocket.open(clientWs);

  expect(created).toHaveLength(1);
  const upstream = created[0];
  expect(upstream.url).toBe("ws://127.0.0.1:4300/api/live");
  expect(upstream.binaryType).toBe("arraybuffer");
  expect(upstream.options.headers.origin).toBe("http://127.0.0.1:3000");
  expect(upstream.options.headers.cookie).toBe("zenith_session=secretcookie");
  expect(upstream.options.headers["user-agent"]).toBe("ZenithTest/1.0");

  for (const forbidden of [
    "host", "connection", "keep-alive", "upgrade", "forwarded",
    "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip",
    "x-hop", "sec-websocket-key", "sec-websocket-version",
    "sec-websocket-extensions", "sec-websocket-protocol", "sec-websocket-accept",
  ]) {
    expect(forbidden in upstream.options.headers).toBe(false);
  }

  upstream.emitOpen();
  const combinedLogs = logs.join("\n");
  expect(combinedLogs).not.toContain("secretcookie");
  expect(combinedLogs).not.toContain("?");
});

test("relays text and binary messages both ways and buffers briefly while CONNECTING", () => {
  let upstream;
  const proxy = createLiveProxy({
    createWebSocket: (url, options) => {
      upstream = new FakeUpstreamWebSocket(url, options);
      return upstream;
    },
  });

  const server = createFakeServer();
  proxy.handleUpgrade(makeUpgradeRequest(), server);
  const clientWs = createFakeClientWs(server.upgrades[0].options.data);
  proxy.websocket.open(clientWs);

  const binaryInput = new Uint8Array([1, 2, 3, 4]);
  proxy.websocket.message(clientWs, "hello-before-open");
  proxy.websocket.message(clientWs, binaryInput);
  // Mutating original buffer after queueing must not corrupt the queued copy.
  binaryInput[0] = 99;
  expect(upstream.sent).toHaveLength(0);

  upstream.emitOpen();
  expect(upstream.sent).toHaveLength(2);
  expect(upstream.sent[0]).toBe("hello-before-open");
  expect(new Uint8Array(upstream.sent[1])).toEqual(new Uint8Array([1, 2, 3, 4]));

  proxy.websocket.message(clientWs, "after-open");
  expect(upstream.sent[2]).toBe("after-open");

  const binaryDown = new Uint8Array([9, 8, 7]).buffer;
  upstream.emitMessage("{\"type\":\"tick\"}");
  upstream.emitMessage(binaryDown);
  expect(clientWs.sent).toEqual(["{\"type\":\"tick\"}", binaryDown]);
});

test("closes both sides when Bun drops an upstream notification", () => {
  const upstream = new FakeUpstreamWebSocket();
  const proxy = createLiveProxy({ createWebSocket: () => upstream });
  const server = createFakeServer();
  proxy.handleUpgrade(makeUpgradeRequest(), server);
  const clientWs = createFakeClientWs(server.upgrades[0].options.data);
  clientWs.send = () => 0;
  proxy.websocket.open(clientWs);
  upstream.emitOpen();
  upstream.emitMessage('{"type":"system.updated"}');
  expect(upstream.closeCalls).toHaveLength(1);
  expect(clientWs.closeCalls[0].code).toBe(1011);
});

test("closes cleanly with 1011 when pending buffer exceeds message count or byte cap", () => {
  const logs = [];
  const upstreams = [];
  const proxy = createLiveProxy({
    createWebSocket: (url, options) => {
      const ws = new FakeUpstreamWebSocket(url, options);
      upstreams.push(ws);
      return ws;
    },
    onLog: (line) => logs.push(line),
  });

  // Count limit (> 8 messages while CONNECTING)
  const server1 = createFakeServer();
  proxy.handleUpgrade(makeUpgradeRequest(), server1);
  const client1 = createFakeClientWs(server1.upgrades[0].options.data);
  proxy.websocket.open(client1);
  for (let i = 0; i < 8; i += 1) {
    proxy.websocket.message(client1, `msg-${i}`);
  }
  expect(client1.closeCalls).toHaveLength(0);
  proxy.websocket.message(client1, "msg-overflow");
  expect(client1.closeCalls).toEqual([{ code: 1011, reason: "Staging tunnel not ready" }]);
  expect(upstreams[0].closeCalls).toEqual([{ code: 1000, reason: "" }]);

  // Byte limit (> 16 KiB while CONNECTING)
  const server2 = createFakeServer();
  proxy.handleUpgrade(makeUpgradeRequest(), server2);
  const client2 = createFakeClientWs(server2.upgrades[0].options.data);
  proxy.websocket.open(client2);
  proxy.websocket.message(client2, new Uint8Array(10 * 1024));
  expect(client2.closeCalls).toHaveLength(0);
  proxy.websocket.message(client2, new Uint8Array(7 * 1024));
  expect(client2.closeCalls).toEqual([{ code: 1011, reason: "Staging tunnel not ready" }]);
  expect(upstreams[1].closeCalls).toEqual([{ code: 1000, reason: "" }]);
  expect(logs.filter((line) => line.includes("pending buffer exceeded"))).toHaveLength(2);
});

test("forwards application close codes 4401 and 4404 verbatim", () => {
  const cases = [
    { code: 4401, reason: "Access ended" },
    { code: 4404, reason: "Universe deleted" },
  ];

  for (const expected of cases) {
    let upstream;
    const proxy = createLiveProxy({
      createWebSocket: (url, options) => {
        upstream = new FakeUpstreamWebSocket(url, options);
        return upstream;
      },
    });
    const server = createFakeServer();
    proxy.handleUpgrade(makeUpgradeRequest(), server);
    const clientWs = createFakeClientWs(server.upgrades[0].options.data);
    proxy.websocket.open(clientWs);
    upstream.emitOpen();
    upstream.emitClose(expected.code, expected.reason);
    expect(clientWs.closeCalls).toEqual([expected]);
  }
});

test("sanitizes reserved close codes and truncates reason to 123 UTF-8 bytes without splitting characters", () => {
  const encoder = new TextEncoder();

  // Upstream reserved codes after open -> 1000
  for (const reserved of [1005, 1006, 1015]) {
    let upstream;
    const proxy = createLiveProxy({
      createWebSocket: (url, options) => {
        upstream = new FakeUpstreamWebSocket(url, options);
        return upstream;
      },
    });
    const server = createFakeServer();
    proxy.handleUpgrade(makeUpgradeRequest(), server);
    const clientWs = createFakeClientWs(server.upgrades[0].options.data);
    proxy.websocket.open(clientWs);
    upstream.emitOpen();
    upstream.emitClose(reserved, "ignored");
    expect(clientWs.closeCalls).toEqual([{ code: 1000, reason: "ignored" }]);
  }

  // Upstream error followed by 1006 -> 1011
  {
    let upstream;
    const proxy = createLiveProxy({
      createWebSocket: (url, options) => {
        upstream = new FakeUpstreamWebSocket(url, options);
        return upstream;
      },
    });
    const server = createFakeServer();
    proxy.handleUpgrade(makeUpgradeRequest(), server);
    const clientWs = createFakeClientWs(server.upgrades[0].options.data);
    proxy.websocket.open(clientWs);
    upstream.emitOpen();
    upstream.emitError();
    upstream.emitClose(1006, "");
    expect(clientWs.closeCalls).toEqual([{ code: 1011, reason: "" }]);
  }

  // Client close with 1001 ("Going Away") -> upstream receives 1000, reason truncated on UTF-8 boundary
  {
    let upstream;
    const proxy = createLiveProxy({
      createWebSocket: (url, options) => {
        upstream = new FakeUpstreamWebSocket(url, options);
        return upstream;
      },
    });
    const server = createFakeServer();
    proxy.handleUpgrade(makeUpgradeRequest(), server);
    const clientWs = createFakeClientWs(server.upgrades[0].options.data);
    proxy.websocket.open(clientWs);
    upstream.emitOpen();
    const longEmojiReason = "é".repeat(80); // 160 UTF-8 bytes
    proxy.websocket.close(clientWs, 1001, longEmojiReason);
    expect(upstream.closeCalls).toHaveLength(1);
    expect(upstream.closeCalls[0].code).toBe(1000);
    const reasonBytes = encoder.encode(upstream.closeCalls[0].reason).byteLength;
    expect(reasonBytes).toBeLessThanOrEqual(123);
    expect(upstream.closeCalls[0].reason).toBe("é".repeat(61));
  }
});

test("handles early client disconnect while upstream is still CONNECTING", () => {
  let upstream;
  const proxy = createLiveProxy({
    createWebSocket: (url, options) => {
      upstream = new FakeUpstreamWebSocket(url, options);
      return upstream;
    },
  });

  const server = createFakeServer();
  proxy.handleUpgrade(makeUpgradeRequest(), server);
  const clientWs = createFakeClientWs(server.upgrades[0].options.data);
  proxy.websocket.open(clientWs);
  proxy.websocket.message(clientWs, "queued");
  proxy.websocket.close(clientWs, 1000, "tab closed");

  expect(upstream.closeCalls).toEqual([{ code: 1000, reason: "tab closed" }]);

  // Late upstream events after client disconnect must be ignored.
  upstream.emitOpen();
  upstream.emitMessage("late");
  expect(upstream.sent).toHaveLength(0);
  expect(clientWs.sent).toHaveLength(0);
});

test("handles unreachable staging tunnel (sync throw and pre-open error) with clean 1011 close", () => {
  const logs = [];

  // Sync constructor failure
  const throwingProxy = createLiveProxy({
    createWebSocket: () => {
      throw new Error("ECONNREFUSED secret");
    },
    onLog: (line) => logs.push(line),
  });
  const server1 = createFakeServer();
  throwingProxy.handleUpgrade(makeUpgradeRequest(), server1);
  const client1 = createFakeClientWs(server1.upgrades[0].options.data);
  throwingProxy.websocket.open(client1);
  expect(client1.closeCalls).toEqual([{ code: 1011, reason: "Staging tunnel unreachable" }]);

  // Async error + close(1006) before open
  let upstream;
  const errorProxy = createLiveProxy({
    createWebSocket: (url, options) => {
      upstream = new FakeUpstreamWebSocket(url, options);
      return upstream;
    },
    onLog: (line) => logs.push(line),
  });
  const server2 = createFakeServer();
  errorProxy.handleUpgrade(makeUpgradeRequest(), server2);
  const client2 = createFakeClientWs(server2.upgrades[0].options.data);
  errorProxy.websocket.open(client2);
  upstream.emitError();
  upstream.emitClose(1006, "");
  expect(client2.closeCalls).toEqual([{ code: 1011, reason: "Staging tunnel unreachable" }]);
  expect(upstream.closeCalls).toEqual([{ code: 1000, reason: "" }]);

  expect(logs).toEqual([
    "[live] /api/live -> closed 1011 tunnel unreachable",
    "[live] /api/live -> closed 1011 tunnel unreachable",
  ]);
  expect(logs.join("\n")).not.toContain("secret");
});

test("ignores logger errors without breaking upgrades or relay", () => {
  let upstream;
  const proxy = createLiveProxy({
    createWebSocket: (url, options) => {
      upstream = new FakeUpstreamWebSocket(url, options);
      return upstream;
    },
    onLog: () => {
      throw new Error("log sink failed");
    },
  });

  const server = createFakeServer();
  const response = proxy.handleUpgrade(makeUpgradeRequest(), server);
  expect(response).toBeUndefined();
  const clientWs = createFakeClientWs(server.upgrades[0].options.data);
  proxy.websocket.open(clientWs);
  upstream.emitOpen();
  upstream.emitMessage("ok");
  expect(clientWs.sent).toEqual(["ok"]);
});
