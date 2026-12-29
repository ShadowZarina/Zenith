import { errors } from "../contracts/errors.js";
import {
  collections, isDomainId, isGrantCurrent, UNIVERSE_SCHEMA_VERSION, universeStates,
} from "../contracts/model.js";
import { logDatabaseError } from "../http.js";
import {
  MAX_WS_CONNECTIONS, MAX_WS_PAYLOAD_BYTES, MAX_WS_PER_SESSION, MAX_WS_PER_UNIVERSE,
  WS_CLOSE_CODES, WS_CLOSE_REASONS,
} from "./constants.js";

const SUBSCRIBE_PROJECTION = Object.freeze({
  galaxies: 0,
  "systems.stars": 0,
  "systems.connections": 0,
  "sessions.tokenVerifier": 0,
});

function addToMapSet(map, key, socket) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(socket);
}

function removeFromMapSet(map, key, socket) {
  const set = map.get(key);
  if (!set) return;
  set.delete(socket);
  if (set.size === 0) map.delete(key);
}

export function isSocketGrantCurrent(socketData, universe, now = new Date()) {
  if (!socketData || !universe || !Array.isArray(universe.sessions)) return false;
  if (socketData.universeId !== universe._id) return false;
  if (!(socketData.expiresAt instanceof Date) || socketData.expiresAt <= now) return false;
  const grant = universe.sessions.find((item) => item._id === socketData.sessionId);
  if (!grant) return false;
  if (grant.role !== socketData.role || grant.credentialVersion !== socketData.credentialVersion) return false;
  if (grant.revokedAt !== null || !(grant.expiresAt instanceof Date) || grant.expiresAt <= now) return false;
  return isGrantCurrent(grant, universe, now);
}

export function createLiveRegistry() {
  const sockets = new Set();
  const byUniverse = new Map();
  const bySession = new Map();
  const bySystem = new Map();

  function addSystemSocket(universeId, systemId, socket) {
    let systems = bySystem.get(universeId);
    if (!systems) {
      systems = new Map();
      bySystem.set(universeId, systems);
    }
    addToMapSet(systems, systemId, socket);
  }

  function removeSystemSocket(universeId, systemId, socket) {
    const systems = bySystem.get(universeId);
    if (!systems) return;
    removeFromMapSet(systems, systemId, socket);
    if (systems.size === 0) bySystem.delete(universeId);
  }

  function canAccept(universeId, sessionId) {
    if (sockets.size >= MAX_WS_CONNECTIONS) return false;
    if ((byUniverse.get(universeId)?.size ?? 0) >= MAX_WS_PER_UNIVERSE) return false;
    if ((bySession.get(sessionId)?.size ?? 0) >= MAX_WS_PER_SESSION) return false;
    return true;
  }

  function register(socket) {
    if (sockets.has(socket)) return true;
    const { universeId, sessionId, subscribedSystemId } = socket.data;
    if (!canAccept(universeId, sessionId)) return false;
    sockets.add(socket);
    addToMapSet(byUniverse, universeId, socket);
    addToMapSet(bySession, sessionId, socket);
    if (subscribedSystemId !== null) {
      addSystemSocket(universeId, subscribedSystemId, socket);
    }
    return true;
  }

  function unregister(socket) {
    if (!sockets.delete(socket)) return;
    const { universeId, sessionId, subscribedSystemId } = socket.data;
    removeFromMapSet(byUniverse, universeId, socket);
    removeFromMapSet(bySession, sessionId, socket);
    if (subscribedSystemId !== null) {
      removeSystemSocket(universeId, subscribedSystemId, socket);
      socket.data.subscribedSystemId = null;
    }
  }

  function setSubscription(socket, systemId) {
    if (!sockets.has(socket)) return false;
    const { universeId, subscribedSystemId } = socket.data;
    if (subscribedSystemId === systemId) return true;
    if (subscribedSystemId !== null) {
      removeSystemSocket(universeId, subscribedSystemId, socket);
    }
    socket.data.subscribedSystemId = systemId;
    addSystemSocket(universeId, systemId, socket);
    return true;
  }

  return {
    canAccept,
    register,
    unregister,
    setSubscription,
    hasSocket: (socket) => sockets.has(socket),
    getUniverseSockets: (universeId) => [...(byUniverse.get(universeId) ?? [])],
    getSessionSockets: (sessionId) => [...(bySession.get(sessionId) ?? [])],
    getSystemSubscribers: (universeId, systemId) => [...(bySystem.get(universeId)?.get(systemId) ?? [])],
    getAllSockets: () => [...sockets],
    counts: () => ({ total: sockets.size, universes: byUniverse.size, sessions: bySession.size }),
  };
}

export function sendLiveMessage(registry, socket, message) {
  try {
    // Bun returns 0 for a dropped nonempty message and -1 for one still queued.
    if (socket.send(message) !== 0) return;
  } catch {
    // A throwing socket needs the same cleanup as a dropped message.
  }
  registry.unregister(socket);
  try {
    socket.close(1011, "Live delivery failed");
  } catch {
    // Socket may already be closed.
  }
}

function sendError(registry, socket, code) {
  const safeCode = Object.hasOwn(errors, code) ? code : "INVALID_REQUEST";
  sendLiveMessage(registry, socket, JSON.stringify({
    type: "error",
    error: { code: safeCode, message: errors[safeCode].message },
  }));
}

function parseSubscribeMessage(message) {
  if (typeof message !== "string") return { errorCode: "INVALID_REQUEST" };
  if (Buffer.byteLength(message, "utf8") > MAX_WS_PAYLOAD_BYTES) {
    return { errorCode: "PAYLOAD_TOO_LARGE" };
  }
  let payload;
  try {
    payload = JSON.parse(message);
  } catch {
    return { errorCode: "INVALID_REQUEST" };
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { errorCode: "INVALID_REQUEST" };
  }
  const proto = Object.getPrototypeOf(payload);
  if (proto !== Object.prototype && proto !== null) {
    return { errorCode: "INVALID_REQUEST" };
  }
  const keys = Object.keys(payload);
  if (keys.length !== 2 || !Object.hasOwn(payload, "type") || !Object.hasOwn(payload, "systemId")) {
    return { errorCode: "INVALID_REQUEST" };
  }
  if (payload.type !== "subscribe" || !isDomainId(payload.systemId)) {
    return { errorCode: "INVALID_REQUEST" };
  }
  return { systemId: payload.systemId };
}

export function createSubscriptionHandler({ getDatabase, registry, lifecycle, getNow = () => new Date() }) {
  const subscribeSeq = new WeakMap();

  async function handleMessage(socket, message) {
    try {
      if (!registry.hasSocket(socket)) return;
      const parsed = parseSubscribeMessage(message);
      if (parsed.errorCode) {
        sendError(registry, socket, parsed.errorCode);
        return;
      }

      const seq = (subscribeSeq.get(socket) ?? 0) + 1;
      subscribeSeq.set(socket, seq);

      let universe;
      try {
        universe = await getDatabase().collection(collections.universes).findOne(
          { _id: socket.data.universeId, schemaVersion: UNIVERSE_SCHEMA_VERSION },
          { projection: SUBSCRIBE_PROJECTION },
        );
      } catch (error) {
        logDatabaseError("liveSubscribe", error);
        if (registry.hasSocket(socket) && subscribeSeq.get(socket) === seq) {
          sendError(registry, socket, "DATABASE_UNAVAILABLE");
        }
        return;
      }

      if (!registry.hasSocket(socket) || subscribeSeq.get(socket) !== seq) return;

      if (!universe || universe.state === universeStates.deleting) {
        lifecycle.closeUniverse(
          socket.data.universeId,
          WS_CLOSE_CODES.UNIVERSE_DELETED,
          WS_CLOSE_REASONS.UNIVERSE_DELETED,
        );
        return;
      }

      if (!isSocketGrantCurrent(socket.data, universe, getNow())) {
        lifecycle.closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
        return;
      }

      const systemExists = Array.isArray(universe.systems)
        && universe.systems.some((sys) => sys?._id === parsed.systemId && sys.universeId === universe._id);
      if (!systemExists) {
        sendError(registry, socket, "NOT_FOUND");
        return;
      }

      if (!registry.setSubscription(socket, parsed.systemId)) return;
      sendLiveMessage(registry, socket, JSON.stringify({
        type: "subscribed",
        universeId: socket.data.universeId,
        systemId: parsed.systemId,
      }));
    } catch {
      if (registry.hasSocket(socket)) {
        sendError(registry, socket, "INTERNAL_ERROR");
      }
    }
  }

  function handleClose(socket) {
    subscribeSeq.delete(socket);
    registry.unregister(socket);
  }

  return { handleMessage, handleClose };
}
