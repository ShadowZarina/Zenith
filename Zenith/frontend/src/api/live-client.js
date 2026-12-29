// @ts-check

export const LIVE_CLOSE_ACCESS_ENDED = 4401;
export const LIVE_CLOSE_UNIVERSE_DELETED = 4404;

const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;
const JITTER_RATIO = 0.2;

/**
 * @typedef {"idle" | "connecting" | "connected" | "reconnecting" | "disconnected" | "revoked"} LiveClientStatus
 */

/**
 * Builds the same-origin `/api/live` WebSocket URL using cookie authentication only
 * (never appends query parameters, tokens, or credentials).
 *
 * @param {{ protocol?: string, host?: string } | null | undefined} [locationImpl]
 * @returns {string}
 */
export function resolveLiveWebSocketUrl(locationImpl) {
  const loc = locationImpl ?? (typeof window !== "undefined" ? window.location : null);
  if (!loc || typeof loc.host !== "string" || loc.host.length === 0) {
    throw new Error("Cannot resolve /api/live WebSocket URL without window.location.host.");
  }
  const scheme = loc.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${loc.host}/api/live`;
}

/**
 * Computes bounded exponential backoff (`1000 -> 2000 -> 4000 -> 8000 -> max 15000ms`)
 * with symmetric ±20% jitter capped at `15000ms`.
 * When `random()` returns `0.5`, yields the exact base tiers (`1000, 2000, 4000, 8000, 15000`).
 *
 * @param {number} attempt Zero-based retry attempt index.
 * @param {() => number} [random] Returns a float in `[0, 1)`.
 * @returns {number}
 */
export function computeReconnectDelay(attempt, random = Math.random) {
  const normalizedAttempt = Number.isInteger(attempt) && attempt > 0 ? attempt : 0;
  const baseDelay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * (2 ** normalizedAttempt));
  const rawSample = Number(random());
  const clampedSample = Number.isFinite(rawSample)
    ? Math.min(1, Math.max(0, rawSample))
    : 0.5;
  const spread = baseDelay * JITTER_RATIO;
  const jittered = baseDelay - spread + (clampedSample * 2 * spread);
  return Math.min(MAX_BACKOFF_MS, Math.max(500, Math.round(jittered)));
}

/**
 * Attaches open/message/close/error handlers to either an `EventTarget`-style
 * WebSocket or a minimal `onopen`/`onmessage`/`onclose`/`onerror` test double.
 *
 * @param {any} ws
 * @param {{
 *   open: () => void,
 *   message: (event: any) => void,
 *   close: (event: any) => void,
 *   error: (event: any) => void,
 * }} handlers
 */
function bindSocketListeners(ws, handlers) {
  if (typeof ws.addEventListener === "function") {
    ws.addEventListener("open", handlers.open);
    ws.addEventListener("message", handlers.message);
    ws.addEventListener("close", handlers.close);
    ws.addEventListener("error", handlers.error);
    return () => {
      if (typeof ws.removeEventListener === "function") {
        ws.removeEventListener("open", handlers.open);
        ws.removeEventListener("message", handlers.message);
        ws.removeEventListener("close", handlers.close);
        ws.removeEventListener("error", handlers.error);
      }
    };
  }

  ws.onopen = handlers.open;
  ws.onmessage = handlers.message;
  ws.onclose = handlers.close;
  ws.onerror = handlers.error;
  return () => {
    if (ws.onopen === handlers.open) ws.onopen = null;
    if (ws.onmessage === handlers.message) ws.onmessage = null;
    if (ws.onclose === handlers.close) ws.onclose = null;
    if (ws.onerror === handlers.error) ws.onerror = null;
  };
}

/**
 * Creates a cookie-authenticated WebSocket live client for `/api/live`.
 *
 * @param {object} [options]
 * @param {string | null} [options.universeId]
 * @param {(url: string) => any} [options.createWebSocket]
 * @param {{ protocol?: string, host?: string }} [options.location]
 * @param {{ addEventListener?: (type: string, listener: () => void) => void, removeEventListener?: (type: string, listener: () => void) => void } | null} [options.eventTarget]
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @param {() => number} [options.random]
 * @param {() => Promise<boolean>} [options.isSessionCurrent]
 * @param {(status: LiveClientStatus) => void} [options.onStatusChange]
 * @param {(payload: { universeId: string, systemId: string }) => void} [options.onSubscribed]
 * @param {(payload: { universeId: string, systemId: string, revision: number }) => void} [options.onSystemUpdated]
 * @param {(payload: { universeId: string }) => void} [options.onHierarchyUpdated]
 * @param {(payload: { code: 4401 | 4404, reason: "access-ended" | "universe-deleted" }) => void} [options.onAccessEnded]
 * @param {(payload: { code: string, message: string }) => void} [options.onError]
 */
export function createLiveClient(options = {}) {
  const createSocket = options.createWebSocket ?? ((url) => new WebSocket(url));
  const setTimer = options.setTimeout ?? globalThis.setTimeout.bind(globalThis);
  const clearTimer = options.clearTimeout ?? globalThis.clearTimeout.bind(globalThis);
  const random = options.random ?? Math.random;
  const onlineTarget = options.eventTarget !== undefined
    ? options.eventTarget
    : (typeof window !== "undefined" ? window : null);

  /** @type {LiveClientStatus} */
  let status = "idle";
  /** @type {string | null} */
  let activeSystemId = null;
  /** @type {string | null} */
  const expectedUniverseId = typeof options.universeId === "string" && options.universeId.length > 0
    ? options.universeId
    : null;
  /** @type {string | null} */
  let confirmedUniverseId = null;
  /** @type {Map<string, number>} */
  const highestSeenRevisionBySystem = new Map();

  let started = false;
  let attempt = 0;
  /** @type {any} */
  let socket = null;
  /** @type {(() => void) | null} */
  let unbindSocket = null;
  /** @type {(() => void) | null} */
  let unbindOnline = null;
  /** @type {any} */
  let reconnectTimer = null;
  let checkingSession = false;

  /**
   * @param {LiveClientStatus} nextStatus
   */
  function setStatus(nextStatus) {
    if (status === nextStatus) return;
    status = nextStatus;
    options.onStatusChange?.(nextStatus);
  }

  function cancelReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimer(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function detachCurrentSocket() {
    const prevSocket = socket;
    const prevUnbind = unbindSocket;
    socket = null;
    unbindSocket = null;
    if (prevUnbind) {
      try {
        prevUnbind();
      } catch {
        // Ignore listener cleanup errors on closed/mocked sockets.
      }
    }
    return prevSocket;
  }

  function handleOnline() {
    reconnectNow();
  }

  function attachOnlineListener() {
    if (unbindOnline || !onlineTarget || typeof onlineTarget.addEventListener !== "function") {
      return;
    }
    onlineTarget.addEventListener("online", handleOnline);
    unbindOnline = () => {
      if (typeof onlineTarget.removeEventListener === "function") {
        onlineTarget.removeEventListener("online", handleOnline);
      }
    };
  }

  function detachOnlineListener() {
    const prevUnbind = unbindOnline;
    unbindOnline = null;
    if (prevUnbind) {
      try {
        prevUnbind();
      } catch {
        // Ignore listener cleanup errors on mocked targets.
      }
    }
  }

  function reconnectNow() {
    if (!started || status === "revoked") return;
    if (status === "reconnecting" || status === "disconnected") {
      cancelReconnectTimer();
      attempt = 0;
      openConnection(true);
    }
  }

  /**
   * @param {string} systemId
   */
  function sendSubscribeFrame(systemId) {
    if (!socket || status !== "connected" || !systemId) return;
    try {
      socket.send(JSON.stringify({ type: "subscribe", systemId }));
    } catch {
      // If send throws while the transport is dropping, close handling will schedule reconnect.
    }
  }

  async function checkSessionAfterDisconnect() {
    if (!options.isSessionCurrent || checkingSession) return;
    checkingSession = true;
    try {
      // A failed browser upgrade hides the HTTP status, including a possible 401.
      const current = await options.isSessionCurrent();
      if (!current && started && status === "reconnecting") {
        handlePermanentRevocation(LIVE_CLOSE_ACCESS_ENDED);
      }
    } catch {
      // A temporary HTTP outage is inconclusive. Keep the scheduled reconnect.
    } finally {
      checkingSession = false;
    }
  }

  function scheduleReconnect() {
    if (!started || status === "revoked" || reconnectTimer !== null) return;
    const delay = computeReconnectDelay(attempt, random);
    attempt += 1;
    setStatus("reconnecting");
    reconnectTimer = setTimer(() => {
      reconnectTimer = null;
      if (!started || status === "revoked") return;
      openConnection(true);
    }, delay);
    void checkSessionAfterDisconnect();
  }

  /**
   * @param {4401 | 4404} code
   */
  function handlePermanentRevocation(code) {
    started = false;
    detachOnlineListener();
    cancelReconnectTimer();
    const prevSocket = detachCurrentSocket();
    setStatus("revoked");
    if (prevSocket) {
      try {
        prevSocket.close(1000);
      } catch {
        // Socket is normally already closed when receiving 4401/4404.
      }
    }
    options.onAccessEnded?.({
      code,
      reason: code === LIVE_CLOSE_UNIVERSE_DELETED ? "universe-deleted" : "access-ended",
    });
  }

  /**
   * @param {any} rawData
   */
  function handleMessageData(rawData) {
    if (typeof rawData !== "string" || rawData.length === 0) return;
    let parsed;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;

    if (parsed.type === "subscribed") {
      if (
        typeof parsed.universeId !== "string"
        || parsed.universeId.length === 0
        || typeof parsed.systemId !== "string"
        || parsed.systemId.length === 0
      ) {
        return;
      }
      if (expectedUniverseId && parsed.universeId !== expectedUniverseId) {
        return;
      }
      if (parsed.systemId !== activeSystemId) {
        return;
      }
      confirmedUniverseId = parsed.universeId;
      attempt = 0;
      options.onSubscribed?.({
        universeId: parsed.universeId,
        systemId: parsed.systemId,
      });
      return;
    }

    if (parsed.type === "system.updated") {
      if (
        typeof parsed.universeId !== "string"
        || parsed.universeId.length === 0
        || typeof parsed.systemId !== "string"
        || parsed.systemId.length === 0
        || !Number.isInteger(parsed.revision)
      ) {
        return;
      }
      const targetUniverseId = expectedUniverseId ?? confirmedUniverseId;
      if (!targetUniverseId || parsed.universeId !== targetUniverseId) {
        return;
      }
      if (!activeSystemId || parsed.systemId !== activeSystemId) {
        return;
      }
      const highestSeen = highestSeenRevisionBySystem.get(parsed.systemId) ?? 0;
      if (parsed.revision <= highestSeen) {
        return;
      }
      highestSeenRevisionBySystem.set(parsed.systemId, parsed.revision);
      options.onSystemUpdated?.({
        universeId: parsed.universeId,
        systemId: parsed.systemId,
        revision: parsed.revision,
      });
      return;
    }

    if (parsed.type === "hierarchy.updated") {
      if (typeof parsed.universeId !== "string" || parsed.universeId.length === 0) {
        return;
      }
      const targetUniverseId = expectedUniverseId ?? confirmedUniverseId;
      if (targetUniverseId && parsed.universeId !== targetUniverseId) {
        return;
      }
      options.onHierarchyUpdated?.({
        universeId: parsed.universeId,
      });
      return;
    }

    if (parsed.type === "error" && parsed.error && typeof parsed.error === "object") {
      options.onError?.({
        code: String(parsed.error.code ?? "LIVE_ERROR"),
        message: String(parsed.error.message ?? "Live connection error."),
      });
      if (parsed.error.code === "DATABASE_UNAVAILABLE" || parsed.error.code === "INTERNAL_ERROR") {
        // The server may still have the previous subscription. Reconnect and subscribe again.
        socket?.close(1000, "Retry subscription");
      }
    }
  }

  /**
   * @param {boolean} isReconnect
   */
  function openConnection(isReconnect) {
    if (!started || status === "revoked") return;
    cancelReconnectTimer();
    detachCurrentSocket();
    setStatus(isReconnect ? "reconnecting" : "connecting");

    let url;
    try {
      url = resolveLiveWebSocketUrl(options.location);
    } catch {
      started = false;
      detachOnlineListener();
      setStatus("disconnected");
      return;
    }

    let ws;
    try {
      ws = createSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    socket = ws;
    unbindSocket = bindSocketListeners(ws, {
      open() {
        if (ws !== socket || !started || status === "revoked") return;
        setStatus("connected");
        if (activeSystemId) {
          sendSubscribeFrame(activeSystemId);
        } else {
          attempt = 0;
        }
      },

      message(event) {
        if (ws !== socket || !started || status === "revoked") return;
        handleMessageData(event?.data);
      },

      close(event) {
        if (ws !== socket) return;
        const code = event?.code;
        if (code === LIVE_CLOSE_ACCESS_ENDED || code === LIVE_CLOSE_UNIVERSE_DELETED) {
          handlePermanentRevocation(code);
          return;
        }
        detachCurrentSocket();
        if (!started || status === "revoked") return;
        scheduleReconnect();
      },

      error() {
        // Wait for the accompanying `close` event so close codes like 4401/4404 are never lost.
      },
    });
  }

  return {
    connect() {
      if (status === "revoked") return;
      if (started && (socket !== null || reconnectTimer !== null)) return;
      started = true;
      attempt = 0;
      attachOnlineListener();
      openConnection(false);
    },

    reconnectNow,

    /**
     * Subscribes to live updates for `systemId` (or clears the active subscription
     * when `null` / `""` is passed). If not yet connected, queues `systemId` to
     * be sent automatically as soon as the socket opens.
     *
     * @param {string | null | undefined} systemId
     */
    subscribe(systemId) {
      if (status === "revoked") return;
      const normalized = typeof systemId === "string" && systemId.trim().length > 0
        ? systemId.trim()
        : null;
      activeSystemId = normalized;
      if (normalized && status === "connected" && socket) {
        sendSubscribeFrame(normalized);
      }
    },

    disconnect() {
      started = false;
      detachOnlineListener();
      cancelReconnectTimer();
      const prevSocket = detachCurrentSocket();
      if (status !== "revoked") {
        setStatus("disconnected");
      }
      if (prevSocket) {
        try {
          prevSocket.close(1000, "Client disconnect");
        } catch {
          // Ignore close errors on already-closed transports.
        }
      }
    },

    /**
     * @returns {LiveClientStatus}
     */
    getStatus() {
      return status;
    },

    /**
     * @returns {string | null}
     */
    getActiveSystemId() {
      return activeSystemId;
    },
  };
}
