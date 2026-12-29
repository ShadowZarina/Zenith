const stagingLiveWs = "ws://127.0.0.1:4300";

const WS_CONNECTING = 0;
const WS_OPEN = 1;

const MAX_PAYLOAD_LENGTH = 4096;
const IDLE_TIMEOUT_SECONDS = 60;
const MAX_PENDING_MESSAGES = 8;
const MAX_PENDING_BYTES = 16 * 1024;
const MAX_CLOSE_REASON_BYTES = 123;

const HOP_BY_HOP_HEADERS = [
  "connection", "keep-alive", "proxy-connection", "proxy-authenticate",
  "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade",
];

const STRIPPED_REQUEST_HEADERS = [
  "host", "content-length", "forwarded", "x-forwarded-for",
  "x-forwarded-host", "x-forwarded-proto", "x-real-ip",
  "sec-websocket-key", "sec-websocket-version",
  "sec-websocket-extensions", "sec-websocket-protocol",
  "sec-websocket-accept",
];

const RESERVED_CLOSE_CODES = new Set([1004, 1005, 1006, 1015]);
const textEncoder = new TextEncoder();

function safeLog(onLog, line) {
  if (typeof onLog !== "function") return;
  try {
    onLog(line);
  } catch {
    // Logging must never break proxy behavior.
  }
}

function isWebSocketUpgradeRequest(request) {
  const upgrade = request.headers.get("upgrade");
  if (upgrade?.trim().toLowerCase() !== "websocket") return false;
  const connection = request.headers.get("connection");
  if (!connection) return false;
  return connection
    .split(",")
    .some((token) => token.trim().toLowerCase() === "upgrade");
}

function buildUpstreamHeaders(original) {
  const headers = new Headers(original);
  const namedHeaders = headers.get("connection")?.split(",").map((name) => name.trim()) ?? [];
  for (const name of [...HOP_BY_HOP_HEADERS, ...namedHeaders, ...STRIPPED_REQUEST_HEADERS]) {
    if (name) headers.delete(name);
  }
  return Object.fromEntries(headers.entries());
}

function sanitizeServerCloseCode(code, fallback = 1000) {
  if (!Number.isInteger(code) || RESERVED_CLOSE_CODES.has(code)) return fallback;
  if ((code >= 1000 && code <= 1014) || (code >= 3000 && code <= 4999)) return code;
  return fallback;
}

function sanitizeClientCloseCode(code, fallback = 1000) {
  if (!Number.isInteger(code)) return fallback;
  if (code === 1000 || (code >= 3000 && code <= 4999)) return code;
  return fallback;
}

function truncateUtf8Bytes(value, maxBytes = MAX_CLOSE_REASON_BYTES) {
  if (typeof value !== "string" || value.length === 0) return "";
  if (textEncoder.encode(value).byteLength <= maxBytes) return value;
  let result = "";
  let usedBytes = 0;
  for (const char of value) {
    const charBytes = textEncoder.encode(char).byteLength;
    if (usedBytes + charBytes > maxBytes) break;
    result += char;
    usedBytes += charBytes;
  }
  return result;
}

function cloneAndMeasureMessage(message) {
  if (typeof message === "string") {
    return { data: message, byteLength: textEncoder.encode(message).byteLength };
  }
  if (message instanceof ArrayBuffer) {
    return { data: message.slice(0), byteLength: message.byteLength };
  }
  if (ArrayBuffer.isView(message)) {
    const copy = message.buffer.slice(message.byteOffset, message.byteOffset + message.byteLength);
    return { data: copy, byteLength: copy.byteLength };
  }
  return { data: message, byteLength: 0 };
}

function safeClose(socket, code, reason) {
  try {
    socket.close(code, reason);
  } catch {
    // Socket may already be closing or closed.
  }
}

export function createLiveProxy({
  upstreamUrl = stagingLiveWs,
  createWebSocket = (url, options) => new WebSocket(url, options),
  onLog,
} = {}) {
  const baseUpstreamUrl = upstreamUrl instanceof URL ? upstreamUrl : new URL(upstreamUrl);

  function clearPending(state) {
    state.pending = [];
    state.pendingBytes = 0;
  }

  function closeUpstream(state, code, reason) {
    const upstream = state.upstream;
    if (!upstream) return;
    if (upstream.readyState === WS_CONNECTING || upstream.readyState === WS_OPEN) {
      safeClose(upstream, sanitizeClientCloseCode(code, 1000), truncateUtf8Bytes(reason));
    }
  }

  function detachUpstream(state) {
    const upstream = state.upstream;
    if (!upstream || !state.listeners) return;
    upstream.removeEventListener("open", state.listeners.open);
    upstream.removeEventListener("message", state.listeners.message);
    upstream.removeEventListener("error", state.listeners.error);
    upstream.removeEventListener("close", state.listeners.close);
    state.listeners = null;
  }

  function finishFromUpstream(ws, state, code, reason, label) {
    if (state.closed) return;
    state.closed = true;
    clearPending(state);
    detachUpstream(state);
    const safeCode = sanitizeServerCloseCode(code, state.upstreamErrored || !state.upstreamOpened ? 1011 : 1000);
    const safeReason = truncateUtf8Bytes(reason);
    safeClose(ws, safeCode, safeReason);
    safeLog(onLog, `[live] ${ws.data.pathname} -> closed ${safeCode}${label ? ` ${label}` : ""}`);
  }

  function handleUpgrade(request, server) {
    const incomingUrl = new URL(request.url);
    const pathname = incomingUrl.pathname;

    if (request.method !== "GET") {
      safeLog(onLog, `[live] ${request.method} ${pathname} -> 405`);
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET", "Cache-Control": "no-store" },
      });
    }

    if (request.url.split("#", 1)[0].includes("?")) {
      safeLog(onLog, `[live] GET ${pathname} -> 400 invalid URL`);
      return new Response("Unexpected query string", {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (!isWebSocketUpgradeRequest(request)) {
      safeLog(onLog, `[live] GET ${pathname} -> 400 non-upgrade`);
      return new Response("Expected a WebSocket upgrade request", {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const targetUrl = new URL(baseUpstreamUrl);
    targetUrl.pathname = pathname;
    targetUrl.search = "";

    const headers = buildUpstreamHeaders(request.headers);
    const upgraded = server.upgrade(request, {
      data: {
        pathname,
        upstreamUrl: targetUrl.href,
        headers,
        state: null,
      },
    });

    if (!upgraded) {
      safeLog(onLog, `[live] GET ${pathname} -> 400 upgrade failed`);
      return new Response("WebSocket upgrade failed", {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return undefined;
  }

  const websocket = {
    maxPayloadLength: MAX_PAYLOAD_LENGTH,
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    sendPings: true,

    open(ws) {
      const state = {
        upstream: null,
        listeners: null,
        pending: [],
        pendingBytes: 0,
        upstreamOpened: false,
        upstreamErrored: false,
        closed: false,
      };
      ws.data.state = state;

      let upstream;
      try {
        upstream = createWebSocket(ws.data.upstreamUrl, { headers: ws.data.headers });
      } catch {
        state.closed = true;
        clearPending(state);
        safeClose(ws, 1011, "Staging tunnel unreachable");
        safeLog(onLog, `[live] ${ws.data.pathname} -> closed 1011 tunnel unreachable`);
        return;
      }

      upstream.binaryType = "arraybuffer";
      state.upstream = upstream;

      const listeners = {
        open() {
          if (state.closed) {
            detachUpstream(state);
            closeUpstream(state, 1000, "");
            return;
          }
          state.upstreamOpened = true;
          safeLog(onLog, `[live] ${ws.data.pathname} -> connected`);
          const queued = state.pending;
          clearPending(state);
          for (const data of queued) {
            try {
              upstream.send(data);
            } catch {
              closeUpstream(state, 1000, "");
              finishFromUpstream(ws, state, 1011, "Staging tunnel error", "tunnel error");
              return;
            }
          }
        },
        message(event) {
          if (state.closed) return;
          try {
            if (ws.send(event.data) === 0) {
              closeUpstream(state, 1000, "");
              finishFromUpstream(ws, state, 1011, "Live delivery failed", "client send failed");
            }
          } catch {
            closeUpstream(state, 1000, "");
            finishFromUpstream(ws, state, 1011, "Live delivery failed", "client send failed");
          }
        },
        error() {
          if (state.closed) return;
          state.upstreamErrored = true;
          if (!state.upstreamOpened) {
            closeUpstream(state, 1000, "");
            finishFromUpstream(ws, state, 1011, "Staging tunnel unreachable", "tunnel unreachable");
          }
        },
        close(event) {
          if (!state.upstreamOpened) {
            finishFromUpstream(ws, state, 1011, "Staging tunnel unreachable", "tunnel unreachable");
            return;
          }
          const fallback = state.upstreamErrored ? 1011 : 1000;
          const code = sanitizeServerCloseCode(event?.code, fallback);
          const reason = typeof event?.reason === "string" ? event.reason : "";
          finishFromUpstream(ws, state, code, reason, "");
        },
      };

      state.listeners = listeners;
      upstream.addEventListener("open", listeners.open);
      upstream.addEventListener("message", listeners.message);
      upstream.addEventListener("error", listeners.error);
      upstream.addEventListener("close", listeners.close);
    },

    message(ws, data) {
      const state = ws.data?.state;
      if (!state || state.closed || !state.upstream) return;

      if (state.upstream.readyState === WS_OPEN) {
        try {
          state.upstream.send(data);
        } catch {
          closeUpstream(state, 1000, "");
          finishFromUpstream(ws, state, 1011, "Staging tunnel error", "tunnel error");
        }
        return;
      }

      if (state.upstream.readyState === WS_CONNECTING) {
        const entry = cloneAndMeasureMessage(data);
        if (
          state.pending.length >= MAX_PENDING_MESSAGES
          || state.pendingBytes + entry.byteLength > MAX_PENDING_BYTES
        ) {
          closeUpstream(state, 1000, "");
          finishFromUpstream(ws, state, 1011, "Staging tunnel not ready", "pending buffer exceeded");
          return;
        }
        state.pending.push(entry.data);
        state.pendingBytes += entry.byteLength;
      }
    },

    close(ws, code, reason) {
      const state = ws.data?.state;
      if (!state || state.closed) return;
      state.closed = true;
      clearPending(state);
      detachUpstream(state);
      closeUpstream(state, code, reason);
      safeLog(onLog, `[live] ${ws.data.pathname} -> client closed ${sanitizeServerCloseCode(code, 1000)}`);
    },
  };

  return {
    handleUpgrade,
    websocket,
  };
}
